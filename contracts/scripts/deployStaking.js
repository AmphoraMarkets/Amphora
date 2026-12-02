// Token day, step one: deploy AmphoraStaking (the safety module) on Elysium, where $AMPHORA lives, owned by the
// Amphora Elysium Safe from the start, then have the Safe list $AMPHORA and USDC as reward tokens.
//
//   Real (one command, from contracts/):
//     DEPLOYER_KEY=0x… STAKING=yes node scripts/deployAll.js --network elysium --only Staking
//     (deploys, runs the Safe step, verifies on Sourcify and hands NEXT_PUBLIC_STAKING to Vercel if VERCEL_TOKEN is set)
//   Rehearsal on a fork (no real funds), with any Elysium token standing in for $AMPHORA:
//     FORK_CHAIN_ID=99901 npx hardhat node --fork https://rpc.elysium.kinetiq.xyz      (another terminal)
//     TOKEN=0x… TEST_HOLDER=0x… node scripts/deployAll.js --network localhost --rehearse elysium --only Staking
//
// TOKEN is optional for real: without it the address is read from amphora.markets, which finds the launch itself.
const fs = require("fs");
const path = require("path");
const { ethers, network } = require("hardhat");
const { record } = require("./lib/record");

const SAFE = process.env.SAFE || "0xD4aA9a122CdC2596C033d65ab50477d0737f1267"; // Amphora Safe on Elysium (1 of 2)
const USDC = "0xb47c4c8f73f009cc0c0d3f92b388d13e293f0b65"; // USDC on Elysium
const OWNER = "0xdF9F650042Dc97206e5b0A9439B9F58931046708"; // deployer, one of the Safe owners
const rehearsal = process.env.REHEARSAL === "1";
const safeAbi = [
  "function getOwners() view returns (address[])", "function getThreshold() view returns (uint256)",
  "function execTransaction(address to, uint256 value, bytes data, uint8 operation, uint256 safeTxGas, uint256 baseGas, uint256 gasPrice, address gasToken, address refundReceiver, bytes signatures) payable returns (bool)"
];
const erc20 = ["function symbol() view returns (string)", "function decimals() view returns (uint8)", "function balanceOf(address) view returns (uint256)", "function approve(address,uint256) returns (bool)", "function transfer(address,uint256) returns (bool)"];

async function tokenAddress() {
  if (process.env.TOKEN) return process.env.TOKEN;
  const r = await (await fetch("https://amphora.markets/api/token-ca", { cache: "no-store" })).json();
  if (!r.address) throw new Error("No $AMPHORA address yet: amphora.markets has not seen the launch. Pass TOKEN=0x… to override.");
  return r.address;
}

async function impersonate(addr) {
  await ethers.provider.send("hardhat_impersonateAccount", [addr]);
  await ethers.provider.send("hardhat_setBalance", [addr, "0x56BC75E2D63100000"]);
  return ethers.getSigner(addr);
}

async function main() {
  if (network.config.chainId !== 99901 && !rehearsal) throw new Error("Use --network elysium ($AMPHORA lives on Elysium)");
  const token = await tokenAddress();
  const t = new ethers.Contract(token, erc20, ethers.provider);
  const [sym, dec] = [await t.symbol(), await t.decimals()];
  console.log("token", token, sym, dec);
  if (!rehearsal && !sym.replace(/^\$/, "").toUpperCase().includes("AMPHORA")) throw new Error(`${token} is ${sym}, not $AMPHORA`);

  const safe = new ethers.Contract(SAFE, safeAbi, ethers.provider);
  const [owners, threshold] = [await safe.getOwners(), await safe.getThreshold()];
  if (!owners.map((o) => o.toLowerCase()).includes(OWNER.toLowerCase())) throw new Error(`${OWNER} is not an owner of ${SAFE}`);

  // 1. Deploy, owned by the Safe from the first block.
  const args = [token, SAFE];
  const s = await (await ethers.getContractFactory("AmphoraStaking")).deploy(...args);
  await s.waitForDeployment(); await record("AmphoraStaking", s, args);
  { // The deploy block lets the monthly vault-boost script read Staked events from where they start.
    const f = path.join(__dirname, "..", "deployments", `${process.env.DEPLOY_TAG || network.name}.json`);
    const all = JSON.parse(fs.readFileSync(f, "utf8")); all.AmphoraStaking.block = (await s.deploymentTransaction().wait()).blockNumber;
    fs.writeFileSync(f, JSON.stringify(all, null, 2)); }
  const addr = await s.getAddress();
  if ((await s.owner()).toLowerCase() !== SAFE.toLowerCase()) throw new Error("owner is not the Safe");
  console.log("✓ AmphoraStaking", addr, "owned by the Safe");

  // 2. The Safe lists $AMPHORA (buybacks) and USDC as reward tokens. A Transaction Builder file is always written, so
  // the step can also be done by hand in the Safe app.
  const calls = [token, USDC].map((r) => ({ to: addr, value: "0", data: s.interface.encodeFunctionData("addRewardToken", [r]), contractMethod: null, contractInputsValues: null }));
  const out = path.join(__dirname, "..", "deployments", `${process.env.DEPLOY_TAG || network.name}-staking-rewards.json`);
  fs.writeFileSync(out, JSON.stringify({ version: "1.0", chainId: "99901", createdAt: Date.now(), meta: { name: "Amphora: staking reward tokens", description: "addRewardToken($AMPHORA) and addRewardToken(USDC)", txBuilderVersion: "1.16.5", createdFromSafeAddress: SAFE }, transactions: calls }, null, 2));
  console.log("  Safe batch written:", path.relative(process.cwd(), out));

  // With a 1-of-n Safe, an owner can run it directly: the owner sends execTransaction itself and the signature is the
  // "pre-validated" kind (r = owner, s = 0, v = 1), valid only because msg.sender is that owner.
  if (Number(threshold) === 1) {
    const signer = rehearsal ? await impersonate(OWNER) : (await ethers.getSigners())[0];
    if (signer.address.toLowerCase() !== OWNER.toLowerCase()) { console.log("  Deployer is not the Safe owner: run the batch in the Safe app."); return; }
    const sig = ethers.concat([ethers.zeroPadValue(OWNER, 32), ethers.ZeroHash, "0x01"]);
    for (const [i, c] of calls.entries()) {
      const tx = await safe.connect(signer).execTransaction(c.to, 0, c.data, 0, 0, 0, 0, ethers.ZeroAddress, ethers.ZeroAddress, sig);
      await tx.wait();
      console.log(`✓ Safe: addRewardToken(${i === 0 ? sym : "USDC"})`);
    }
  }
  const n = Number(await s.rewardTokensLength());
  if (n < 2) throw new Error(`only ${n} reward tokens listed`);
  console.log(`✓ ${n} reward tokens listed`);

  // 3. Rehearsal only: a holder stakes, the Safe adds a reward, the holder can claim it.
  if (rehearsal && process.env.TEST_HOLDER) {
    const h = await impersonate(process.env.TEST_HOLDER);
    const bal = await t.balanceOf(h.address);
    if (bal === 0n) throw new Error("TEST_HOLDER holds none of the token");
    const amt = bal / 10n;
    await (await t.connect(h).approve(addr, amt)).wait();
    await (await s.connect(h).stake(amt)).wait();
    console.log("✓ staked", ethers.formatUnits(amt, dec), sym, "→ assetsOf", ethers.formatUnits(await s.assetsOf(h.address), dec));
    const sf = await impersonate(SAFE);
    const reward = amt / 20n;
    await (await t.connect(h).transfer(SAFE, reward)).wait();
    await (await t.connect(sf).approve(addr, reward)).wait();
    await (await s.connect(sf).addReward(token, reward)).wait();
    const p = await s.pending(h.address, token);
    console.log("✓ buyback reward added, pending for staker", ethers.formatUnits(p, dec), sym);
    if (p === 0n) throw new Error("reward did not reach the staker");
    const before = await t.balanceOf(h.address);
    await (await s.connect(h).claim()).wait();
    console.log("✓ claimed", ethers.formatUnits((await t.balanceOf(h.address)) - before, dec), sym);
  }
  console.log("\nNEXT_PUBLIC_STAKING=" + addr);
}
main().catch((e) => { console.error(e); process.exit(1); });
