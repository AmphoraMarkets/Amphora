// Fork test for AmphoraMorphoSwap: run against `npx hardhat node --fork <hyperevm rpc>` with the Next app on :3100.
// npx hardhat run scripts/forkMorphoSwap.js --network localhost
const { ethers, network } = require("hardhat");
const fs = require("fs");

const MORPHO = "0x68e37dE8d93d3496ae143F2E900490f6280C57cD";
const ROUTER = "0x6131B5fae19EA4f9D964eAc0408E4408b66337b5";
const API = process.env.API || "http://localhost:3100";

const mAbi = [
  "function setAuthorization(address,bool)",
  "function position(bytes32,address) view returns (uint256,uint128,uint128)",
  "function supplyCollateral((address,address,address,address,uint256),uint256,address,bytes)",
  "function borrow((address,address,address,address,uint256),uint256,uint256,address,address) returns (uint256,uint256)",
  "function supply((address,address,address,address,uint256),uint256,uint256,address,bytes) returns (uint256,uint256)",
  "function market(bytes32) view returns (uint128,uint128,uint128,uint128,uint128,uint128)"
];
const HL_DATA = "0x4f4d4cA1e0a8A21FE0B460613bEbe917f2eb4326"; // HyperLend data provider: its aTokens hold plenty of USDC to seed with

/** Mainnet markets can be fully lent out; on the fork, top a market up so the test has room to borrow. */
async function seed(m, P, need) {
  const morpho = await ethers.getContractAt(mAbi, MORPHO);
  const k = await morpho.market(m.id);
  if (k[0] - k[2] >= need) return;
  const dp = await ethers.getContractAt(["function getReserveTokensAddresses(address) view returns (address,address,address)"], HL_DATA);
  const [holderAddr] = await dp.getReserveTokensAddresses(m.params.loanToken);
  await network.provider.request({ method: "hardhat_impersonateAccount", params: [holderAddr] });
  await network.provider.request({ method: "hardhat_setBalance", params: [holderAddr, "0x3635C9ADC5DEA00000"] });
  const holder = await ethers.getSigner(holderAddr);
  await (await new ethers.Contract(m.params.loanToken, eAbi, holder).approve(MORPHO, need)).wait();
  await (await morpho.connect(holder).supply(P(m), need, 0, holderAddr, "0x")).wait();
  console.log("seeded", m.collateral.symbol, "/", m.loan.symbol, "market with", ethers.formatUnits(need, 6));
}
const eAbi = ["function approve(address,uint256) returns (bool)", "function balanceOf(address) view returns (uint256)", "function deposit() payable"];

async function main() {
  const d = JSON.parse(fs.readFileSync("/tmp/m.json"));
  const pick = (c, l) => d.markets.find((m) => m.collateral.symbol === c && m.loan.symbol === "USDC" && m.lltv === l);
  const src = pick("WHYPE", 0.77), dst = pick("kHYPE", 0.77);
  const P = (m) => [m.params.loanToken, m.params.collateralToken, m.params.oracle, m.params.irm, BigInt(m.params.lltv)];

  const userAddr = "0x7a3b9ce4d2f1a0b5c6e8d9f0a1b2c3d4e5f6071a";
  await network.provider.request({ method: "hardhat_impersonateAccount", params: [userAddr] });
  await network.provider.request({ method: "hardhat_setBalance", params: [userAddr, "0x3635C9ADC5DEA00000"] });
  await network.provider.request({ method: "evm_increaseTime", params: [120] });
  const user = await ethers.getSigner(userAddr);
  await seed(src, P, ethers.parseUnits("20000", 6));
  await seed(dst, P, ethers.parseUnits("20000", 6));
  const morpho = new ethers.Contract(MORPHO, mAbi, user);
  const wh = new ethers.Contract(src.params.collateralToken, eAbi, user);
  const kh = new ethers.Contract(dst.params.collateralToken, eAbi, user);

  // Open a WHYPE/USDC position at ~50% LTV.
  const coll = ethers.parseUnits("100", 18);
  await (await wh.deposit({ value: coll })).wait();
  await (await wh.approve(MORPHO, coll)).wait();
  await (await morpho.supplyCollateral(P(src), coll, userAddr, "0x")).wait();
  const borrow = ethers.parseUnits(String(Math.floor(src.collateral.priceUsd * 100 * 0.5)), 6);
  await (await morpho.borrow(P(src), borrow, 0, userAddr, userAddr)).wait();

  const Helper = await ethers.getContractFactory("AmphoraMorphoSwap", user);
  const helper = await Helper.deploy(MORPHO, ROUTER);
  await helper.waitForDeployment();
  const h = await helper.getAddress();

  // Route: all old collateral → new collateral, helper as sender and recipient.
  const q = await fetch(`${API}/api/swap/quote?tokenIn=${src.params.collateralToken}&tokenOut=${dst.params.collateralToken}&amountIn=${coll}`).then((r) => r.json());
  const b = await fetch(`${API}/api/swap/build`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ routeSummary: q.routeSummary, sender: h, slippageBps: 50 }) }).then((r) => r.json());
  if (!b.data) throw new Error("build failed " + JSON.stringify(b));
  const minOut = (BigInt(b.amountOut) * 995n) / 1000n;

  // Unauthorized call must fail; authorized one must move the whole position.
  let failed = false;
  try { await (await helper.swapCollateral(P(src), P(dst), b.data, minOut)).wait(); } catch { failed = true; }
  console.log("without authorization reverts:", failed);
  await (await morpho.setAuthorization(h, true)).wait();
  const rc = await (await helper.swapCollateral(P(src), P(dst), b.data, minOut)).wait();

  // Leverage on the new market: flash-borrow 1,000 USDC → kHYPE → supply, plus 5 kHYPE added from the wallet.
  const route = async (tin, tout, amt) => {
    const q2 = await fetch(`${API}/api/swap/quote?tokenIn=${tin}&tokenOut=${tout}&amountIn=${amt}`).then((r) => r.json());
    return fetch(`${API}/api/swap/build`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ routeSummary: q2.routeSummary, sender: h, slippageBps: 300 }) }).then((r) => r.json());
  };
  const before = await morpho.position(dst.id, userAddr);
  const lev = ethers.parseUnits("1000", 6);
  const r1 = await route(src.params.loanToken, dst.params.collateralToken, lev);
  const add = ethers.parseUnits("5", 18);
  await (await kh.approve(h, add)).wait().catch(() => {});
  const khBal = await kh.balanceOf(userAddr);
  const addAmt = khBal >= add ? add : 0n;
  await (await helper.leverage(P(dst), addAmt, lev, r1.data, (BigInt(r1.amountOut) * 960n) / 1000n)).wait();
  const afterLev = await morpho.position(dst.id, userAddr);
  console.log("leverage: collateral", ethers.formatUnits(before[2], 18), "→", ethers.formatUnits(afterLev[2], 18), "added from wallet", ethers.formatUnits(addAmt, 18), "borrowShares", before[1].toString(), "→", afterLev[1].toString());

  // Close everything: sell all collateral for USDC, repay, keep the rest.
  const usdcC = new ethers.Contract(src.params.loanToken, eAbi, user);
  const u0 = await usdcC.balanceOf(userAddr);
  // The leverage swap just moved the fork's pools, which the live router does not know: re-quote up to three times.
  for (let i = 0; ; i++) {
    const r2 = await route(dst.params.collateralToken, src.params.loanToken, afterLev[2]);
    try { await (await helper.close(P(dst), r2.data, (BigInt(r2.amountOut) * 960n) / 1000n)).wait(); break; }
    catch (e) { if (i === 2) throw e; console.log("  close: re-quoting after", String(e.message).slice(0, 80)); }
  }
  const closed = await morpho.position(dst.id, userAddr);
  console.log("close: borrowShares", closed[1].toString(), "collateral", closed[2].toString(), "USDC returned", ethers.formatUnits((await usdcC.balanceOf(userAddr)) - u0, 6));
  await (await morpho.setAuthorization(h, false)).wait();

  const s = await morpho.position(src.id, userAddr), t = await morpho.position(dst.id, userAddr);
  console.log("gas", rc.gasUsed.toString());
  console.log("old market  borrowShares", s[1].toString(), "collateral", ethers.formatUnits(s[2], 18));
  console.log("new market  borrowShares", t[1].toString(), "collateral", ethers.formatUnits(t[2], 18), "kHYPE");
  for (const [n, c] of [["USDC", new ethers.Contract(src.params.loanToken, eAbi, user)], ["WHYPE", wh], ["kHYPE", kh]]) {
    console.log("helper", n, (await c.balanceOf(h)).toString());
  }
  console.log("user USDC", ethers.formatUnits(await new ethers.Contract(src.params.loanToken, eAbi, user).balanceOf(userAddr), 6), "(borrowed", ethers.formatUnits(borrow, 6) + ")");
}

main().catch((e) => { console.error(e); process.exit(1); });
