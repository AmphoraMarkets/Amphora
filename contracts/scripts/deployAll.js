#!/usr/bin/env node
// One command to put every Amphora contract on chain, verify the source and hand the addresses to the app.
//
//   Rehearsal on a local fork (no real funds):
//     npx hardhat node --fork https://rpc.hyperliquid.xyz/evm   (another terminal)
//     node scripts/deployAll.js --network localhost
//     (Elysium: fork https://rpc.elysium.kinetiq.xyz instead, then add --rehearse elysium)
//   For real:
//     DEPLOYER_KEY=0x… KEEPER=0x… BENEFICIARY=0x… CONFIRM=yes \
//     [ETHERSCAN_API_KEY=…] [VERCEL_TOKEN=…] node scripts/deployAll.js --network hyperevm   (no key: verified on Sourcify)
//     DEPLOYER_KEY=0x… UPDATER=0x… node scripts/deployAll.js --network elysium
//
// It is resumable: contracts already in deployments/<network>.json are skipped, so a failed run can simply be run again.
// Options: --only Protector,Stops   --skip-verify   --skip-env
const { execFileSync } = require("child_process");
const fs = require("fs");
const path = require("path");
const { AbiCoder } = require("ethers");

const STEPS = {
  hyperevm: [
    { script: "deployProtector.js", out: { AmphoraProtector: "NEXT_PUBLIC_PROTECTOR" } },
    { script: "deployStops.js", out: { AmphoraStops: "NEXT_PUBLIC_STOPS" } },
    { script: "deployRefinancer.js", out: { AmphoraRefinancer: "NEXT_PUBLIC_REFINANCER" } },
    { script: "deployMorphoSwap.js", out: { AmphoraMorphoSwap: "NEXT_PUBLIC_MORPHO_SWAP" }, needs: "CONFIRM" },
    { script: "deployMigrator.js", out: { AmphoraMigrator: "NEXT_PUBLIC_MIGRATOR" } },
    { script: "deployAaveGuard.js", out: { AmphoraAaveGuard: "NEXT_PUBLIC_AAVE_GUARD" } },
    { script: "deployFelixGuard.js", out: { AmphoraFelixGuard: "NEXT_PUBLIC_FELIX_GUARD" } },
    { script: "deployAutoRefi.js", out: { AmphoraAutoRefi: "NEXT_PUBLIC_AUTO_REFI", AmphoraAutoYield: "NEXT_PUBLIC_AUTO_YIELD", AmphoraRateOrder: "NEXT_PUBLIC_RATE_ORDER" } },
    { script: "deployPreLiquidator.js", out: { AmphoraPreLiquidator: "PRE_LIQUIDATOR" } },
    { script: "deployLiquidator.js", out: { AmphoraLiquidator: "LIQUIDATOR" } },
    { script: "deployYieldToHype.js", out: { HyperCorePriceFeed: "HYPE_PRICE_FEED", AmphoraYieldToHype: "NEXT_PUBLIC_YIELD_TO_HYPE" } }
  ],
  elysium: [
    { script: "deployRiskOracle.js", out: { AmphoraRiskOracle: "NEXT_PUBLIC_RISK_ORACLE" } },
    // Token day: only with STAKING=yes, once $AMPHORA is live (see deployStaking.js).
    { script: "deployStaking.js", out: { AmphoraStaking: "NEXT_PUBLIC_STAKING" }, needs: "STAKING" }
  ]
};
const CHAIN = { hyperevm: 999, elysium: 99901 };

const arg = (k) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : undefined; };
const net = arg("--network") || "hyperevm";
const rehearsal = net === "localhost";
const only = (arg("--only") || "").split(",").filter(Boolean).map((x) => (x.startsWith("Amphora") ? x : `Amphora${x}`));
// A rehearsal deploys the HyperEVM set unless --rehearse elysium is given (fork Elysium on :8545 first).
const rehearseNet = arg("--rehearse") || "hyperevm";
const steps = STEPS[rehearsal ? rehearseNet : net];
if (!steps) throw new Error(`Unknown network ${net} (hyperevm, elysium or localhost)`);
const tag = rehearsal ? (rehearseNet === "elysium" ? "rehearsal-elysium" : "rehearsal") : net;
const file = path.join(__dirname, "..", "deployments", `${tag}.json`);
// A rehearsal runs against a fresh fork, so last time's addresses are stale: start clean unless --resume is given.
if (rehearsal && !process.argv.includes("--resume") && fs.existsSync(file)) fs.rmSync(file);
const read = () => (fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : {});
if (!rehearsal && !process.env.DEPLOYER_KEY) throw new Error("Set DEPLOYER_KEY");

// 0. HyperEVM fast blocks fit only 2M gas; most Amphora contracts need 2–5M to deploy, so the deployer must be on
// big blocks (30M gas, about one a minute). Checked here so a real deploy never half-runs and stalls.
if (net === "hyperevm") {
  const { Wallet } = require("ethers");
  const me = new Wallet(process.env.DEPLOYER_KEY).address;
  const rpc = process.env.HYPEREVM_RPC || "https://rpc.hyperliquid.xyz/evm";
  const out = execFileSync("curl", ["-s", "-m", "20", "-X", "POST", "-H", "content-type: application/json", "--data", JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_usingBigBlocks", params: [me] }), rpc]).toString();
  const big = (() => { try { return JSON.parse(out).result; } catch { return undefined; } })();
  if (big !== true) {
    console.error(`\n✗ ${me} is not on big blocks (eth_usingBigBlocks → ${big}). Turn them on first, then run this again:\n` +
      `    KEY=$DEPLOYER_KEY npx tsx scripts/bigBlocks.mts     (from the repository root)\n` +
      `  The address must exist on HyperCore: send it any small balance there first. Turn big blocks off after the deploy\n` +
      `  with --off if the same key will send everyday transactions.`);
    process.exit(1);
  }
  console.log(`✓ ${me} uses big blocks`);
}

// 1. Deploy what is missing.
for (const s of steps) {
  const names = Object.keys(s.out);
  if (only.length && !names.some((n) => only.includes(n))) continue;
  const have = read();
  if (names.every((n) => have[n])) { console.log(`✓ ${names.join(", ")} already deployed`); continue; }
  if (s.needs && process.env[s.needs] !== "yes" && !rehearsal) { console.log(`… ${names.join(", ")} skipped: set ${s.needs}=yes to include it`); continue; }
  console.log(`→ ${s.script}`);
  execFileSync("npx", ["hardhat", "run", `scripts/${s.script}`, "--network", net], {
    stdio: "inherit", cwd: path.join(__dirname, ".."),
    env: { ...process.env, DEPLOY_TAG: tag, ...(rehearsal ? { REHEARSAL: "1", CONFIRM: "yes" } : {}) }
  });
}
const done = read();
console.log("\nDeployed:");
for (const s of steps) for (const [n, env] of Object.entries(s.out)) if (done[n]) console.log(`  ${env}=${done[n].address}`);
if (rehearsal) { console.log("\nRehearsal only: nothing verified or sent to Vercel."); process.exit(0); }

(async () => {
  // 2. Verify the source on the explorer (Etherscan API v2 covers HyperEVM).
  if (!process.argv.includes("--skip-verify")) {
    const key = process.env.ETHERSCAN_API_KEY;
    if (!key) await verifySourcify(done);
    else for (const [name, d] of Object.entries(done)) {
      if (d.verified) continue;
      const bi = findBuildInfo(name);
      if (!bi) { console.log(`  ${name}: build info not found, run npx hardhat compile`); continue; }
      const art = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "out", "src", `${name}.sol`, `${name}.json`), "utf8"));
      const ctor = art.abi.find((x) => x.type === "constructor");
      const encoded = ctor ? AbiCoder.defaultAbiCoder().encode(ctor.inputs.map((i) => i.type), d.args).slice(2) : "";
      const body = new URLSearchParams({ module: "contract", action: "verifysourcecode", apikey: key, chainid: String(CHAIN[net]), codeformat: "solidity-standard-json-input", sourceCode: JSON.stringify(bi.input), contractaddress: d.address, contractname: `${bi.source}:${name}`, compilerversion: `v${bi.solcLongVersion}`, constructorArguements: encoded });
      const r = await (await fetch(`https://api.etherscan.io/v2/api?chainid=${CHAIN[net]}`, { method: "POST", body })).json();
      if (r.status !== "1") { console.log(`  ${name}: ${r.result}`); continue; }
      let st = "Pending";
      for (let i = 0; i < 20 && /Pending/i.test(st); i++) {
        await new Promise((ok) => setTimeout(ok, 5000));
        st = (await (await fetch(`https://api.etherscan.io/v2/api?chainid=${CHAIN[net]}&module=contract&action=checkverifystatus&guid=${r.result}&apikey=${key}`)).json()).result;
      }
      console.log(`  ${name}: ${st}`);
      if (/Pass|Already Verified/i.test(st)) { const all = read(); all[name].verified = true; fs.writeFileSync(file, JSON.stringify(all, null, 2)); }
    }
  }
  // 3. Hand the addresses to the app (Vercel env), then redeploy.
  if (!process.argv.includes("--skip-env")) {
    const token = process.env.VERCEL_TOKEN, project = process.env.VERCEL_PROJECT_ID || "prj_DcbJIvgJmc9RgsZaGRkVJTSij8Y5", team = process.env.VERCEL_TEAM_ID;
    if (!token) { console.log("\n… Vercel env skipped: set VERCEL_TOKEN (or paste the lines above into Vercel → Settings → Environment Variables)"); return; }
    for (const s of steps) for (const [n, env] of Object.entries(s.out)) {
      if (!done[n]) continue;
      const r = await fetch(`https://api.vercel.com/v10/projects/${project}/env?upsert=true${team ? `&teamId=${team}` : ""}`, { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify({ key: env, value: done[n].address, type: "plain", target: ["production", "preview"] }) });
      console.log(`  ${env}: ${r.ok ? "set" : `failed (${r.status})`}`);
    }
    if (process.env.VERCEL_DEPLOY_HOOK) { await fetch(process.env.VERCEL_DEPLOY_HOOK, { method: "POST" }); console.log("  redeploy started"); }
    else console.log("  Redeploy the app (push to main or Redeploy in Vercel) so it picks the addresses up.");
  }
})().catch((e) => { console.error(e); process.exit(1); });

// Without an Etherscan key, verify on Sourcify (free, no key; covers HyperEVM 999 and Elysium 99901).
async function verifySourcify(done) {
  console.log("\n… verifying on Sourcify (no ETHERSCAN_API_KEY set)");
  const API = "https://sourcify.dev/server/v2";
  for (const [name, d] of Object.entries(done)) {
    if (d.verified) continue;
    const bi = findBuildInfo(name);
    if (!bi) { console.log(`  ${name}: build info not found, run npx hardhat compile`); continue; }
    try {
      const res = await fetch(`${API}/verify/${CHAIN[net]}/${d.address}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ stdJsonInput: bi.input, compilerVersion: bi.solcLongVersion, contractIdentifier: `${bi.source}:${name}` }) });
      const j = await res.json().catch(() => ({}));
      if (res.status === 409) { console.log(`  ${name}: already verified`); }
      else if (!j.verificationId) { console.log(`  ${name}: ${j.message || j.customCode || res.status}`); continue; }
      else {
        let job = {};
        for (let i = 0; i < 24 && !job.isJobCompleted; i++) { await new Promise((ok) => setTimeout(ok, 5000)); job = await (await fetch(`${API}/verify/${j.verificationId}`)).json().catch(() => ({})); }
        if (!job.isJobCompleted || job.error) { console.log(`  ${name}: ${job.error?.message || "still pending"}`); continue; }
        console.log(`  ${name}: ${job.contract?.match || "verified"} on Sourcify`);
      }
      const all = read(); all[name].verified = true; fs.writeFileSync(file, JSON.stringify(all, null, 2));
    } catch (e) { console.log(`  ${name}: ${String(e.message).slice(0, 80)}`); }
  }
}

function findBuildInfo(name) {
  const dir = path.join(__dirname, "..", "out", "build-info");
  for (const f of fs.readdirSync(dir)) {
    const bi = JSON.parse(fs.readFileSync(path.join(dir, f), "utf8"));
    const source = Object.keys(bi.output.contracts || {}).find((src) => bi.output.contracts[src][name] && src.startsWith("src/"));
    if (source) return { input: bi.input, solcLongVersion: bi.solcLongVersion, source };
  }
  return null;
}
