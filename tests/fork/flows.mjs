// End-to-end flow checks on a local fork of HyperEVM.
// Needs: `npx hardhat node --fork <rpc>` on :8545 (from contracts/) and the app on :3100 (`next start -p 3100`).
// Run: node tests/fork/flows.mjs   → exits 1 if any flow fails.
import { createPublicClient, createWalletClient, defineChain, formatUnits, http, maxUint256, parseAbi, parseUnits } from "viem";

const API = process.env.API ?? "http://localhost:3100";
const T = { timeout: 280_000 };
const chain = defineChain({ id: 31337, name: "fork", nativeCurrency: { name: "HYPE", symbol: "HYPE", decimals: 18 }, rpcUrls: { default: { http: ["http://127.0.0.1:8545"] } } });
const pub = createPublicClient({ chain, transport: http(undefined, T) });
// A fresh, non-default address: aggregators refuse well-known test accounts.
const me = "0x7a3b9ce4d2f1a0b5c6e8d9f0a1b2c3d4e5f60b01";
await pub.request({ method: "hardhat_impersonateAccount", params: [me] });
await pub.request({ method: "hardhat_setBalance", params: [me, "0x3635C9ADC5DEA00000"] });
await pub.request({ method: "evm_increaseTime", params: [120] }); await pub.request({ method: "evm_mine", params: [] });
const w = createWalletClient({ chain, transport: http(undefined, T), account: me });

const WHYPE = "0x5555555555555555555555555555555555555555";
const KHYPE = "0xfD739d4e423301CE9385c1fb8850539D657C296D";
const USDC = "0xb88339CB7199b77E23DB6E890353E22632Ba630f";
const POOL = "0x00A89d7a5A02160f20150EbEA7a2b5E4879A1A8b"; // HyperLend
const MORPHO = "0x68e37dE8d93d3496ae143F2E900490f6280C57cD";
const erc = parseAbi(["function approve(address,uint256) returns (bool)", "function balanceOf(address) view returns (uint256)", "function deposit() payable", "function withdraw(uint256)"]);
const pool = parseAbi(["function supply(address,uint256,address,uint16)", "function borrow(address,uint256,uint256,uint16,address)", "function repay(address,uint256,uint256,address) returns (uint256)", "function withdraw(address,uint256,address) returns (uint256)", "function getUserAccountData(address) view returns (uint256,uint256,uint256,uint256,uint256,uint256)"]);
const MP = "(address loanToken, address collateralToken, address oracle, address irm, uint256 lltv)";
const mo = parseAbi([`function supplyCollateral(${MP} m, uint256 assets, address onBehalf, bytes data)`, `function borrow(${MP} m, uint256 assets, uint256 shares, address onBehalf, address receiver) returns (uint256, uint256)`, `function repay(${MP} m, uint256 assets, uint256 shares, address onBehalf, bytes data) returns (uint256, uint256)`, `function withdrawCollateral(${MP} m, uint256 assets, address onBehalf, address receiver)`, "function position(bytes32 id, address user) view returns (uint256, uint128, uint128)"]);
const vaultAbi = parseAbi(["function deposit(uint256,address) returns (uint256)", "function redeem(uint256,address,address) returns (uint256)", "function balanceOf(address) view returns (uint256)"]);

// Seed the test wallet with USDC from a large holder (Morpho itself) so repays can cover accrued interest.
async function seedUsdc(amount) {
  await pub.request({ method: "hardhat_impersonateAccount", params: [MORPHO] });
  await pub.request({ method: "hardhat_setBalance", params: [MORPHO, "0xDE0B6B3A7640000"] });
  const whale = createWalletClient({ chain, transport: http(undefined, T), account: MORPHO });
  const h = await whale.writeContract({ address: USDC, abi: parseAbi(["function transfer(address,uint256) returns (bool)"]), functionName: "transfer", args: [me, amount] });
  await pub.waitForTransactionReceipt({ hash: h });
}
const go = async (req) => { const h = await w.writeContract(req); const r = await pub.waitForTransactionReceipt({ hash: h }); if (r.status !== "success") throw new Error(`reverted: ${req.functionName}`); };
const bal = (t) => pub.readContract({ address: t, abi: erc, functionName: "balanceOf", args: [me] });
const assert = (c, m) => { if (!c) throw new Error(m); };
const results = [];
await seedUsdc(parseUnits("2000", 6));
async function flow(name, fn) {
  const t = Date.now();
  try { await fn(); results.push([name, "ok", Date.now() - t]); console.log(`✓ ${name}`); }
  catch (e) { results.push([name, "FAIL", Date.now() - t]); console.log(`✗ ${name}: ${String(e.message ?? e).split("\n")[0]}`); }
}

await flow("HyperLend: wrap, supply, borrow, repay all, withdraw all", async () => {
  await go({ address: WHYPE, abi: erc, functionName: "deposit", value: parseUnits("100", 18) });
  await go({ address: WHYPE, abi: erc, functionName: "approve", args: [POOL, parseUnits("100", 18)] });
  await go({ address: POOL, abi: pool, functionName: "supply", args: [WHYPE, parseUnits("100", 18), me, 0] });
  await go({ address: POOL, abi: pool, functionName: "borrow", args: [USDC, parseUnits("500", 6), 2n, 0, me] });
  assert((await bal(USDC)) >= parseUnits("500", 6), "no USDC after borrow");
  await go({ address: USDC, abi: erc, functionName: "approve", args: [POOL, maxUint256] });
  await go({ address: POOL, abi: pool, functionName: "repay", args: [USDC, maxUint256, 2n, me] });
  const acct = await pub.readContract({ address: POOL, abi: pool, functionName: "getUserAccountData", args: [me] });
  assert(acct[1] === 0n, `debt left: ${acct[1]}`);
  await go({ address: POOL, abi: pool, functionName: "withdraw", args: [WHYPE, maxUint256, me] });
  assert((await bal(WHYPE)) >= parseUnits("99.99", 18), "collateral not returned");
});

await flow("Kyber route via the app API: WHYPE → kHYPE", async () => {
  const amt = parseUnits("5", 18);
  if ((await bal(WHYPE)) < amt) await go({ address: WHYPE, abi: erc, functionName: "deposit", value: amt });
  const q = await fetch(`${API}/api/swap/quote?tokenIn=${WHYPE}&tokenOut=${KHYPE}&amountIn=${amt}`).then((r) => r.json());
  assert(q.routeSummary, `no quote: ${JSON.stringify(q).slice(0, 120)}`);
  const b = await fetch(`${API}/api/swap/build`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ routeSummary: q.routeSummary, sender: me, slippageBps: 300 }) }).then((r) => r.json());
  assert(b.to && b.data, `no build: ${JSON.stringify(b).slice(0, 120)}`);
  await go({ address: WHYPE, abi: erc, functionName: "approve", args: [b.to, amt] });
  const k0 = await bal(KHYPE);
  const h = await w.sendTransaction({ to: b.to, data: b.data, value: BigInt(b.value || "0") });
  assert((await pub.waitForTransactionReceipt({ hash: h })).status === "success", "swap reverted");
  assert((await bal(KHYPE)) > k0, "no kHYPE received");
});

const markets = (await fetch(`${API}/api/morpho`).then((r) => r.json()).catch(() => ({}))).markets ?? [];
const m = markets.filter((x) => x.collateral.symbol === "WHYPE" && x.loan.symbol === "USDC").sort((a, b) => b.liquidityUsd - a.liquidityUsd)[0];

await flow("Morpho: supply collateral, borrow, repay by shares, withdraw", async () => {
  assert(m, "no WHYPE/USDC market from /api/morpho");
  const P = { ...m.params, lltv: BigInt(m.params.lltv) };
  await go({ address: WHYPE, abi: erc, functionName: "deposit", value: parseUnits("50", 18) });
  await go({ address: WHYPE, abi: erc, functionName: "approve", args: [MORPHO, parseUnits("50", 18)] });
  await go({ address: MORPHO, abi: mo, functionName: "supplyCollateral", args: [P, parseUnits("50", 18), me, "0x"] });
  await go({ address: MORPHO, abi: mo, functionName: "borrow", args: [P, parseUnits("300", 6), 0n, me, me] });
  const pos = await pub.readContract({ address: MORPHO, abi: mo, functionName: "position", args: [m.id, me] });
  await go({ address: USDC, abi: erc, functionName: "approve", args: [MORPHO, maxUint256] });
  await go({ address: MORPHO, abi: mo, functionName: "repay", args: [P, 0n, pos[1], me, "0x"] });
  const after = await pub.readContract({ address: MORPHO, abi: mo, functionName: "position", args: [m.id, me] });
  assert(after[1] === 0n, "debt shares left");
  await go({ address: MORPHO, abi: mo, functionName: "withdrawCollateral", args: [P, after[2], me, me] });
});

await flow("Morpho vault: deposit and redeem", async () => {
  const vaults = ((await fetch(`${API}/api/morpho`).then((r) => r.json())).vaults ?? []).filter((x) => x.asset.symbol === "USDC");
  assert(vaults.length, "no USDC vault");
  const amt = parseUnits("100", 6);
  // A vault can be at its supply caps at fork time; any USDC vault taking the deposit proves the flow.
  const errors = [];
  for (const v of vaults.slice(0, 4)) {
    try {
      await go({ address: USDC, abi: erc, functionName: "approve", args: [v.address, amt] });
      await go({ address: v.address, abi: vaultAbi, functionName: "deposit", args: [amt, me] });
      const sh = await pub.readContract({ address: v.address, abi: vaultAbi, functionName: "balanceOf", args: [me] });
      await go({ address: v.address, abi: vaultAbi, functionName: "redeem", args: [sh, me, me] });
      console.log(`  via ${v.name}`);
      return;
    } catch (e) { errors.push(`${v.name}: ${String(e.shortMessage ?? e.message).split("\n")[0]}`); }
  }
  throw new Error(errors.join(" | "));
});

await flow("App read APIs answer", async () => {
  for (const p of ["/api/v1/risk/HYPE", "/api/v1/rates?collateral=HYPE&borrow=USDC", "/api/v1/yields?asset=USDC", "/api/v1/fixed-yield", `/api/v1/wallets/${me}/loans`]) {
    const r = await fetch(API + p);
    assert(r.ok, `${p} → ${r.status}`);
  }
});

console.table(results.map(([n, s, ms]) => ({ flow: n, result: s, seconds: (ms / 1000).toFixed(1) })));
process.exit(results.some((r) => r[1] !== "ok") ? 1 : 0);
