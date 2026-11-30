#!/usr/bin/env node
// Hand every Amphora contract over to the team's Safe multisig.
//
//   Propose (from the deployer):  DEPLOYER_KEY=0x… SAFE=0xSafe node scripts/handover.js --network hyperevm
//   Then in the Safe: Apps → Transaction Builder → drag in deployments/<network>-accept-ownership.json → sign.
//   Check at any time:            SAFE=0xSafe node scripts/handover.js --network hyperevm --check
//
// Step 1 proposes the Safe as owner on each contract (two-step ownership, nothing changes yet). Step 2 is one Safe
// batch that calls acceptOwnership on all of them. Before proposing, the script checks that SAFE really is a Safe with a
// threshold of at least 2 (override with ALLOW_LOW_THRESHOLD=yes), so ownership can never go to a typo or a single key.
// Rehearsal on a fork: SAFE=<any address> node scripts/handover.js --network localhost --accept-as-safe
const fs = require("fs");
const path = require("path");
const { ethers } = require("ethers");

const arg = (k) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : undefined; };
const has = (k) => process.argv.includes(k);
const net = arg("--network") || "hyperevm";
const RPC = { hyperevm: process.env.HYPEREVM_RPC || "https://rpc.hyperliquid.xyz/evm", elysium: process.env.ELYSIUM_RPC || "https://rpc.elysium.kinetiq.xyz", localhost: "http://127.0.0.1:8545" }[net];
const CHAIN = { hyperevm: 999, elysium: 99901, localhost: 31337 }[net];
const tag = net === "localhost" ? "rehearsal" : net;
const file = path.join(__dirname, "..", "deployments", `${tag}.json`);
const ABI = [
  "function owner() view returns (address)", "function pendingOwner() view returns (address)",
  "function transferOwnership(address)", "function proposeOwner(address)", "function acceptOwnership()"
];
const SAFE_ABI = ["function getOwners() view returns (address[])", "function getThreshold() view returns (uint256)", "function VERSION() view returns (string)"];
const PROPOSE_WITH = { AmphoraRiskOracle: "proposeOwner", AmphoraMarket: "proposeOwner" };

(async () => {
  if (!fs.existsSync(file)) throw new Error(`No ${path.basename(file)}: deploy first (scripts/deployAll.js).`);
  const safe = ethers.getAddress((process.env.SAFE || "").toLowerCase());
  const provider = new ethers.JsonRpcProvider(RPC, CHAIN);
  const deployed = JSON.parse(fs.readFileSync(file, "utf8"));
  const names = Object.keys(deployed).filter((n) => n !== "AmphoraMorphoSwap"); // the swap helper has no owner

  // 1. Is SAFE really a Safe, with more than one signer required?
  if (net !== "localhost") {
    if ((await provider.getCode(safe)) === "0x") throw new Error(`${safe} has no code: that is not a Safe.`);
    const s = new ethers.Contract(safe, SAFE_ABI, provider);
    const [owners, threshold, version] = await Promise.all([s.getOwners(), s.getThreshold(), s.VERSION().catch(() => "?")]);
    console.log(`Safe ${safe} v${version}: ${threshold} of ${owners.length} signers`);
    if (threshold < 2n && process.env.ALLOW_LOW_THRESHOLD !== "yes") throw new Error("Threshold below 2: one lost or stolen key could own Amphora. Raise it, or set ALLOW_LOW_THRESHOLD=yes.");
  }

  const read = async (n) => { const c = new ethers.Contract(deployed[n].address, ABI, provider); return { n, c, owner: await c.owner(), pending: await c.pendingOwner().catch(() => ethers.ZeroAddress) }; };
  const show = async () => {
    for (const n of names) { const r = await read(n); console.log(`  ${n.padEnd(22)} owner ${r.owner}${r.pending !== ethers.ZeroAddress ? `  pending ${r.pending}` : ""}${r.owner === safe ? "  ✓ Safe" : ""}`); }
  };
  if (has("--check")) { await show(); return; }

  // 2. Propose the Safe on every contract the deployer still owns.
  const signer = net === "localhost" ? await provider.getSigner(0) : new ethers.Wallet(process.env.DEPLOYER_KEY || "", provider);
  const me = await signer.getAddress();
  for (const n of names) {
    const r = await read(n);
    if (r.owner === safe) { console.log(`✓ ${n} already owned by the Safe`); continue; }
    if (r.pending === safe) { console.log(`… ${n} already proposed, waiting for the Safe to accept`); continue; }
    if (r.owner !== me) { console.log(`! ${n} is owned by ${r.owner}, not the deployer: skipped`); continue; }
    const tx = await r.c.connect(signer)[PROPOSE_WITH[n] || "transferOwnership"](safe);
    await tx.wait();
    console.log(`→ ${n}: Safe proposed (${tx.hash})`);
  }

  // 3. One Safe Transaction Builder batch: acceptOwnership on every contract waiting for the Safe.
  const iface = new ethers.Interface(ABI);
  const waiting = [];
  for (const n of names) { const r = await read(n); if (r.pending === safe) waiting.push(n); }
  const batch = {
    version: "1.0", chainId: String(CHAIN), createdAt: Date.now(),
    meta: { name: "Amphora: accept ownership", description: `acceptOwnership on ${waiting.length} contracts`, txBuilderVersion: "1.16.5", createdFromSafeAddress: safe },
    transactions: waiting.map((n) => ({ to: deployed[n].address, value: "0", data: iface.encodeFunctionData("acceptOwnership"), contractMethod: null, contractInputsValues: null }))
  };
  const out = path.join(__dirname, "..", "deployments", `${tag}-accept-ownership.json`);
  fs.writeFileSync(out, JSON.stringify(batch, null, 2));
  console.log(`\n${waiting.length} contracts wait for the Safe. Batch for the Transaction Builder: ${path.relative(process.cwd(), out)}`);

  // Fork rehearsal only: play the Safe and accept, then show the result.
  if (net === "localhost" && has("--accept-as-safe")) {
    await provider.send("hardhat_impersonateAccount", [safe]);
    await provider.send("hardhat_setBalance", [safe, "0x56BC75E2D63100000"]);
    for (const t of batch.transactions) await provider.waitForTransaction(await provider.send("eth_sendTransaction", [{ from: safe, to: t.to, data: t.data }]));
    console.log("Accepted as the Safe (fork only).");
  }
  await show();
})().catch((e) => { console.error(e.message || e); process.exit(1); });
