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
  } else {
    // No key: ask Sourcify, which needs none.
    const r = await (await fetch(`https://sourcify.dev/server/v2/contract/999/${d.address}`)).json().catch(() => null);
    const ok = !!r?.match;
    add(`${name}: source verified`, ok || !!d.verified, ok ? `${r.match} on Sourcify` : d.verified ? "verified (from deployAll)" : "not verified on Sourcify");
  }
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
// Public pages people will open from the announcement, each answering 200 with its own share image.
const PAGES = ["/", "/launch", "/app", "/app/borrow", "/app/earn", "/status", "/security", "/terms", "/privacy", "/help", "/docs", "/developers"];
const pageRes = await Promise.all(PAGES.map(async (p) => {
  const r = await fetch(SITE + p).catch(() => null);
  const html = r?.ok ? await r.text() : "";
  return { p, code: r?.status ?? 0, og: /<meta property="og:image"/.test(html), title: /<title>[^<]{3,}<\/title>/.test(html) };
}));
const badPages = pageRes.filter((x) => x.code !== 200 || !x.title);
add("Public pages answer", badPages.length === 0, badPages.length ? badPages.map((x) => `${x.p} ${x.code}`).join(", ") : `${PAGES.length} pages OK`);
const noOg = pageRes.filter((x) => x.code === 200 && !x.og);
add("Share images on every page", noOg.length === 0, noOg.length ? noOg.map((x) => x.p).join(", ") : "all have og:image", false);
const og = await fetch(`${SITE}/opengraph-image`).catch(() => null);
add("Main share image renders", !!og?.ok && (og.headers.get("content-type") ?? "").startsWith("image/"), og ? `${og.status} ${og.headers.get("content-type")}` : "no answer");
// Files tools and agents read.
for (const f of ["/robots.txt", "/sitemap.xml", "/openapi.json", "/llms.txt", "/changelog/rss.xml", "/status/rss.xml"]) {
  const r = await fetch(SITE + f).catch(() => null);
  add(`${f} served`, !!r?.ok, r ? String(r.status) : "no answer", f === "/robots.txt" || f === "/sitemap.xml");
}
const robots = await (await fetch(`${SITE}/robots.txt`).catch(() => null))?.text().catch(() => "") ?? "";
add("Search engines allowed", !/Disallow:\s*\/\s*$/m.test(robots.split(/User-agent:\s*\*/i)[1]?.split(/User-agent:/i)[0] ?? ""), "robots.txt does not block the whole site");
// Security headers on the landing page.
const head = await fetch(SITE).catch(() => null);
const h = (n: string) => head?.headers.get(n) ?? "";
add("Security headers", !!h("strict-transport-security") && !!h("content-security-policy") && /nosniff/.test(h("x-content-type-options")), ["strict-transport-security", "content-security-policy", "x-content-type-options"].filter((n) => !h(n)).join(", ") || "HSTS, CSP, nosniff");
// Canonical address points at the domain the site is served from.
const canon = (await (await fetch(SITE).catch(() => null))?.text().catch(() => "") ?? "").match(/<link rel="canonical" href="([^"]+)"/)?.[1] ?? "";
add("Canonical matches the site", !canon || canon.startsWith(new URL(SITE).origin), canon ? `canonical ${new URL(canon).origin}, served from ${new URL(SITE).origin}` : "no canonical on /", false);

const limits = await (await fetch(`${SITE}/api/keeper-limits`)).json().catch(() => null) as { paused: boolean; maxUsd: number | null } | null;
add("Keepers not paused", !!limits && !limits.paused, limits ? (limits.paused ? "emergency stop is ON" : "running") : "no answer");
add("Guarded-launch limit set", !!limits?.maxUsd, limits?.maxUsd ? `$${limits.maxUsd.toLocaleString("en-US")}` : "none: set {\"maxUsd\": 25000} via /api/admin/keepers", false);

// Report.
const w = Math.max(...rows.map((r) => r.check.length));
for (const r of rows) console.log(`${r.ok ? "PASS" : r.must ? "FAIL" : "WARN"}  ${r.check.padEnd(w)}  ${r.detail}`);
const fails = rows.filter((r) => !r.ok && r.must).length;
console.log(fails ? `\nNO-GO: ${fails} must-pass check(s) failed.` : "\nGO: every must-pass check passed.");
process.exit(fails ? 1 : 0);
