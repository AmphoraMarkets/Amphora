/**
 * Go / no-go before announcing a launch. Reads the chain, the explorer and the live site; prints every check and exits
 * non-zero if any must-pass check fails.
 *
 *   SAFE=0xSafe KEEPER=0xKeeper [ETHERSCAN_API_KEY=…] [SITE=https://amphora.markets] npx tsx scripts/launchCheck.mts
 */
import { readFileSync, existsSync } from "fs";
import { createPublicClient, formatEther, getAddress, http, parseAbi, type Address } from "viem";
import { hyperEvm } from "../lib/chains";

const SITE = process.env.SITE ?? "https://amphora-seven.vercel.app";
const SAFE = process.env.SAFE ? getAddress(process.env.SAFE.toLowerCase()) : null;
const KEEPER = process.env.KEEPER ? getAddress(process.env.KEEPER.toLowerCase()) : null;
const file = "contracts/deployments/hyperevm.json";
const evm = createPublicClient({ chain: hyperEvm, transport: http(process.env.HYPEREVM_RPC) });
const ROLE = parseAbi(["function owner() view returns (address)", "function pendingOwner() view returns (address)", "function keeper() view returns (address)"]);
const ENV_OF: Record<string, string> = {
  AmphoraProtector: "protect", AmphoraStops: "stops", AmphoraRefinancer: "refinance", AmphoraAaveGuard: "aaveGuard", AmphoraFelixGuard: "felixGuard",
  AmphoraAutoRefi: "crossRefi", AmphoraAutoYield: "autoYield", AmphoraRateOrder: "rateOrders", AmphoraPreLiquidator: "softLiq"
};

type Row = { check: string; ok: boolean; must: boolean; detail: string };
const rows: Row[] = [];
const add = (check: string, ok: boolean, detail: string, must = true) => rows.push({ check, ok, must, detail });

// Contracts on chain.
const deployed: Record<string, { address: Address; verified?: boolean }> = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {};
add("Contracts deployed", Object.keys(deployed).length > 0, Object.keys(deployed).length ? `${Object.keys(deployed).length} in ${file}` : `no ${file} yet (run scripts/deployAll.js)`);
add("SAFE and KEEPER given", !!SAFE && !!KEEPER, `SAFE=${SAFE ?? "missing"} KEEPER=${KEEPER ?? "missing"}`);
for (const [name, d] of Object.entries(deployed)) {
  const code = await evm.getCode({ address: d.address }).catch(() => undefined);
  if (!code || code === "0x") { add(`${name}: code`, false, `nothing at ${d.address}`); continue; }
  if (name === "AmphoraMorphoSwap") { add(`${name}: code`, true, d.address); continue; }
  const [owner, pending, keeper] = await Promise.all(["owner", "pendingOwner", "keeper"].map((fn) => evm.readContract({ address: d.address, abi: ROLE, functionName: fn as "owner" }).catch(() => null)));
  add(`${name}: owner is the Safe`, !!SAFE && owner === SAFE, `owner ${owner}${pending && pending !== "0x0000000000000000000000000000000000000000" ? `, pending ${pending}` : ""}`);
  if (keeper !== null) add(`${name}: keeper`, !!KEEPER && keeper === KEEPER, `keeper ${keeper}`);
  if (process.env.ETHERSCAN_API_KEY) {
    const r = await (await fetch(`https://api.etherscan.io/v2/api?chainid=999&module=contract&action=getsourcecode&address=${d.address}&apikey=${process.env.ETHERSCAN_API_KEY}`)).json().catch(() => null);
    add(`${name}: source verified`, !!r?.result?.[0]?.SourceCode, r?.result?.[0]?.SourceCode ? "verified" : "not verified");
  } else add(`${name}: source verified`, !!d.verified, d.verified ? "verified (from deployAll)" : "unknown: set ETHERSCAN_API_KEY", false);
}

// Keeper wallet.
if (KEEPER) {
  const bal = Number(formatEther(await evm.getBalance({ address: KEEPER })));
  add("Keeper gas", bal >= 0.2, `${bal.toFixed(3)} HYPE (want ≥ 0.2 for launch week)`);
}

// The live site.
const status = await (await fetch(`${SITE}/api/status`)).json().catch(() => null) as { status: string; checks: { id: string; status: string; detail: string; group: string }[] } | null;
add("Site reachable", !!status, status ? `${SITE} answers` : `${SITE}/api/status did not answer`);
if (status) {
  add("Status not down", status.status !== "down", `overall ${status.status}`);
  const k = (id: string) => status.checks.find((c) => c.id === id);
  for (const [name, job] of Object.entries(ENV_OF)) if (deployed[name]) {
    const c = k(`k-${job}`);
    add(`App knows ${name}`, !!c && !/not deployed/.test(c.detail), c ? c.detail : "no keeper check on /status");
  }
  const contracts = status.checks.filter((c) => c.group === "Contracts");
  if (Object.keys(deployed).length) add("Role watcher green", contracts.length > 0 && contracts.every((c) => c.status === "ok"), contracts.length ? contracts.filter((c) => c.status !== "ok").map((c) => c.detail).join("; ") || "all ok" : "no contract checks on /status (addresses not in Vercel?)");
  add("Keeper gas wallet on /status", k("keeper-gas")?.status === "ok", k("keeper-gas")?.detail ?? "missing");
}
const limits = await (await fetch(`${SITE}/api/keeper-limits`)).json().catch(() => null) as { paused: boolean; maxUsd: number | null } | null;
add("Keepers not paused", !!limits && !limits.paused, limits ? (limits.paused ? "emergency stop is ON" : "running") : "no answer");
add("Guarded-launch limit set", !!limits?.maxUsd, limits?.maxUsd ? `$${limits.maxUsd.toLocaleString("en-US")}` : "none: set {\"maxUsd\": 25000} via /api/admin/keepers", false);

// Report.
const w = Math.max(...rows.map((r) => r.check.length));
for (const r of rows) console.log(`${r.ok ? "PASS" : r.must ? "FAIL" : "WARN"}  ${r.check.padEnd(w)}  ${r.detail}`);
const fails = rows.filter((r) => !r.ok && r.must).length;
console.log(fails ? `\nNO-GO: ${fails} must-pass check(s) failed.` : "\nGO: every must-pass check passed.");
process.exit(fails ? 1 : 0);
