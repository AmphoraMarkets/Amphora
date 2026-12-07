import { get, put } from "@vercel/blob";
import { createPublicClient, http, parseAbi, type Address, type Hash, type Hex } from "viem";
import { elysium } from "./chains";

/**
 * Finds the $AMPHORA contract address on its own, the moment the dev wallet launches it on Montra.
 * Only the address is shown on the site; the /token page stays hidden until NEXT_PUBLIC_TOKEN_ADDRESS is set.
 *
 * Two independent sources are checked, so one being down never hides the address:
 *  1. Elysium RPC logs that name the dev wallet in any indexed topic (launch events, the dev's own buy).
 *  2. The explorer's list of transactions sent by the dev wallet.
 * Every transaction found must be signed by the dev wallet itself; each contract it touched is kept only
 * if its name or symbol says Amphora. The first match is saved to Blob, so after launch the answer is a single read.
 */
export const TOKEN_DEV = "0xC71D418e70cf78Eff3c2FE2fe88B29F6433e5f65" as Address; // current relaunch dev wallet (earlier launches are in RETIRED)
const START_BLOCK = 15_500_000n; // 2 Dec 2026, before the launch
const CACHE = "token/ca-v2.json"; // v1 held the first launch (retired)
/** Earlier launches that must never be shown again. */
const RETIRED = new Set(["0xdcf6dbfc7e583619976f2f558d3e3ae4c3ddec3e", "0x702fda5bb8056416bd16d669d3f2614b2c91649b", "0xcc1eaf3bfa9e60f1accb05d68561394be1f0b112"]);
const EXPLORER_API = "https://elysium.kinetiq.xyz/explorer/api";

export type TokenCa = { address: Address; name: string; symbol: string; block: number; foundAt: string; source: string };

const ely = createPublicClient({ chain: elysium, transport: http(process.env.ELYSIUM_RPC || undefined, { timeout: 12_000, retryCount: 2 }) });
const erc20 = parseAbi(["function name() view returns (string)", "function symbol() view returns (string)"]);
const hasBlob = () => !!process.env.BLOB_READ_WRITE_TOKEN;
const devTopic = ("0x" + TOKEN_DEV.slice(2).toLowerCase().padStart(64, "0")) as Hex;

async function readCache(): Promise<TokenCa | null> {
  if (!hasBlob()) return null;
  try { const r = await get(CACHE, { access: "private", useCache: false }); return r && r.statusCode === 200 ? ((await new Response(r.stream).json()) as TokenCa) : null; } catch { return null; }
}

/** Is this contract the Amphora token? Its name or symbol must say so; spam airdrops to the dev wallet do not. */
async function check(address: Address) {
  const [name, symbol] = await Promise.all([
    ely.readContract({ address, abi: erc20, functionName: "name" }).catch(() => ""),
    ely.readContract({ address, abi: erc20, functionName: "symbol" }).catch(() => "")
  ]);
  const ok = [name, symbol].some((s) => s.replace(/^\$/, "").toLowerCase().includes("amphora"));
  return ok ? { name, symbol } : null;
}

/** Hashes of transactions whose logs name the dev wallet, oldest first, searched in shrinking block windows if the RPC refuses a range. */
async function hashesFromLogs(): Promise<Hash[]> {
  const latest = await ely.getBlockNumber();
  const out = new Map<Hash, number>();
  const scan = async (from: bigint, to: bigint, depth = 0): Promise<void> => {
    try {
      const rows = await Promise.all([1, 2, 3].map((i) => {
        const topics: (Hex | null)[] = [null, null, null, null]; topics[i] = devTopic;
        return ely.request({ method: "eth_getLogs", params: [{ fromBlock: `0x${from.toString(16)}`, toBlock: `0x${to.toString(16)}`, topics: topics.slice(0, i + 1) }] }) as Promise<{ transactionHash: Hash; blockNumber: Hex }[]>;
      }));
      rows.flat().forEach((l) => out.set(l.transactionHash, Number(l.blockNumber)));
    } catch (e) {
      if (depth > 8 || to - from < 2_000n) throw e;
      const mid = from + (to - from) / 2n;
      await scan(from, mid, depth + 1); await scan(mid + 1n, to, depth + 1);
    }
  };
  for (let a = START_BLOCK; a <= latest; a += 2_000_000n) await scan(a, a + 1_999_999n > latest ? latest : a + 1_999_999n);
  // Oldest first: the launch is the dev wallet's first transaction that touches the token.
  return [...out].sort((a, b) => a[1] - b[1]).map(([h]) => h);
}

/** Hashes of transactions sent by the dev wallet, from the explorer. */
async function hashesFromExplorer(): Promise<Hash[]> {
  const r = await fetch(`${EXPLORER_API}?module=account&action=txlist&address=${TOKEN_DEV}&startblock=${START_BLOCK}&sort=asc`, { cache: "no-store", signal: AbortSignal.timeout(12_000) });
  const j = (await r.json()) as { result?: { hash: Hash; isError?: string }[] | string };
  return Array.isArray(j.result) ? j.result.filter((t) => t.isError !== "1").map((t) => t.hash) : [];
}

async function fromHashes(hashes: Hash[], source: string): Promise<TokenCa | null> {
  const seen = new Set<string>();
  const hits: TokenCa[] = [];
  for (const h of hashes.slice(-60)) {
    const rc = await ely.getTransactionReceipt({ hash: h }).catch(() => null);
    // Only transactions the dev wallet signed itself: a fake "Amphora" token sent to the dev wallet by someone else never counts.
    if (!rc || rc.status !== "success" || rc.from.toLowerCase() !== TOKEN_DEV.toLowerCase()) continue;
    const addrs = [rc.contractAddress, ...rc.logs.map((l) => l.address)].filter(Boolean) as Address[];
    for (const a of addrs) {
      const k = a.toLowerCase(); if (seen.has(k) || RETIRED.has(k)) continue; seen.add(k);
      const ok = await check(a);
      if (ok) hits.push({ address: a, ...ok, block: Number(rc.blockNumber), foundAt: new Date().toISOString(), source });
    }
  }
  // Newest launch wins: a relaunch replaces the previous token.
  return hits.sort((x, y) => y.block - x.block)[0] ?? null;
}

let memo: { at: number; v: TokenCa | null } | null = null;

/** The token address: the env value if set, then the saved discovery, then a fresh search (at most every 20 seconds per instance). */
export async function tokenCa(): Promise<TokenCa | null> {
  const env = process.env.NEXT_PUBLIC_TOKEN_ADDRESS;
  if (env) return { address: env as Address, name: "Amphora", symbol: "AMPHORA", block: 0, foundAt: "", source: "env" };
  if (memo?.v) return memo.v;
  if (memo && Date.now() - memo.at < 20_000) return null;
  const cached = await readCache();
  if (cached && !RETIRED.has(cached.address.toLowerCase())) { memo = { at: Date.now(), v: cached }; return cached; }
  const found = await discover();
  memo = { at: Date.now(), v: found };
  return found;
}

/** Searches both sources; saves the first match so it never has to be found again. */
export async function discover(): Promise<TokenCa | null> {
  const sources: [string, () => Promise<Hash[]>][] = [["rpc-logs", hashesFromLogs], ["explorer", hashesFromExplorer]];
  let found: TokenCa | null = null;
  for (const [name, fn] of sources) {
    const hashes = await fn().catch(() => [] as Hash[]);
    if (!hashes.length) continue;
    found = await fromHashes(hashes, name);
    if (found) break;
  }
  if (found && hasBlob()) await put(CACHE, JSON.stringify(found), { access: "private", allowOverwrite: true, addRandomSuffix: false, contentType: "application/json" }).catch(() => null);
  return found;
}
