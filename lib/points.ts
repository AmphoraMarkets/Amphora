import { get, put } from "@vercel/blob";
import { parseAbi, parseAbiItem, type Address, type Hex } from "viem";
import { evm } from "./onchain";
import { AMPHORA_VAULT, OWN_MARKETS } from "./curator";
import { MORPHO, morphoAbi } from "./morpho";
import { readProtected } from "./protector";

/**
 * Amphora Points, season 0: rewards early users for what they actually do on-chain, counted once per UTC day and
 * kept private until the token page goes live (then shown per wallet and used for the airdrop).
 *   - USDC in the Amphora vault: 1 point per $1 per day
 *   - USDC supplied to an Amphora Morpho market: 1 point per $1 per day; borrowed from it: 2 points per $1 per day
 *   - a Morpho loan under Amphora auto-protect: 0.5 point per $1 of debt per day
 * Only positions read from the chain count (no self-reported activity), team wallets and Amphora's own contracts
 * are left out, and a wallet needs at least $10 in a category on the day for it to count.
 * Wallets are found two ways: event logs of the vault and markets (when the node allows the range), and wallets that
 * connected to Amphora (the app sends their public address). Either way only on-chain balances decide the points.
 */
const STATE = "points/s0-v1.json";
const START_BLOCK = 52_790_000n; // a little before the vault was created (2 Dec 2026)
const MIN_USD = 10;
const RATE = { vault: 1, supply: 1, borrow: 2, protect: 0.5 } as const;
const TEAM = new Set([
  "0xdf9f650042dc97206e5b0a9439b9f58931046708", // deployer
  "0x1be95f5c23c4935aeac5357ab447f35eed9626c0", // keeper
  "0x9c1ef712103bed47ce664b228d1163b507457405", // admin Safe
  "0x583964d5ba47d3209dbd85df72674b1981d31ace", // team wallet (Safe signer)
  "0x000000000000000000000000000000000000dead",
  "0x0000000000000000000000000000000000000000"
]);

export type Tally = { vault: number; supply: number; borrow: number; protect: number; total: number; days: number };
type State = { lastBlock: string; lastDay: string; vaultHolders: string[]; marketUsers: string[]; points: Record<string, Tally> };

const hasBlob = () => !!process.env.BLOB_READ_WRITE_TOKEN;
const CANDIDATES = "points/candidates-v1.json";
async function readCandidates(): Promise<string[]> {
  if (!hasBlob()) return [];
  try { const r = await get(CANDIDATES, { access: "private", useCache: false }); return r && r.statusCode === 200 ? ((await new Response(r.stream).json()) as string[]) : []; } catch { return []; }
}
/** A wallet that connected to Amphora: checked on-chain at the next daily count. */
export async function addCandidate(address: string) {
  if (!hasBlob() || !/^0x[0-9a-fA-F]{40}$/.test(address)) return;
  const a = address.toLowerCase(), list = await readCandidates();
  if (list.includes(a) || list.length >= 50_000) return;
  await put(CANDIDATES, JSON.stringify([...list, a]), { access: "private", allowOverwrite: true, addRandomSuffix: false, contentType: "application/json" });
}
async function readState(): Promise<State> {
  const empty: State = { lastBlock: (START_BLOCK - 1n).toString(), lastDay: "", vaultHolders: [], marketUsers: [], points: {} };
  if (!hasBlob()) return empty;
  try { const r = await get(STATE, { access: "private", useCache: false }); return r && r.statusCode === 200 ? { ...empty, ...((await new Response(r.stream).json()) as State) } : empty; } catch { return empty; }
}

const transfer = parseAbiItem("event Transfer(address indexed from, address indexed to, uint256 value)");
const supplyEv = parseAbiItem("event Supply(bytes32 indexed id, address indexed caller, address indexed onBehalf, uint256 assets, uint256 shares)");
const borrowEv = parseAbiItem("event Borrow(bytes32 indexed id, address caller, address indexed onBehalf, address indexed receiver, uint256 assets, uint256 shares)");
const vaultAbi = parseAbi(["function balanceOf(address) view returns (uint256)", "function convertToAssets(uint256) view returns (uint256)"]);

/** New addresses that touched the vault or Amphora's markets since the last pass, read in block chunks. */
async function scan(from: bigint, to: bigint) {
  const holders = new Set<string>(), users = new Set<string>();
  const step = 2_000n;
  for (let a = from; a <= to; a += step) {
    const b = a + step - 1n > to ? to : a + step - 1n;
    let t, s, br;
    try {
      [t, s, br] = await Promise.all([
        AMPHORA_VAULT ? evm.getLogs({ address: AMPHORA_VAULT, event: transfer, fromBlock: a, toBlock: b }) : Promise.resolve([]),
        OWN_MARKETS.length ? evm.getLogs({ address: MORPHO, event: supplyEv, args: { id: OWN_MARKETS as Hex[] }, fromBlock: a, toBlock: b }) : Promise.resolve([]),
        OWN_MARKETS.length ? evm.getLogs({ address: MORPHO, event: borrowEv, args: { id: OWN_MARKETS as Hex[] }, fromBlock: a, toBlock: b }) : Promise.resolve([])
      ]);
    } catch { return { holders, users, complete: false }; } // node refused the range: rely on connected wallets this time
    for (const l of t) holders.add((l.args.to as string).toLowerCase());
    for (const l of s) users.add((l.args.onBehalf as string).toLowerCase());
    for (const l of br) users.add((l.args.onBehalf as string).toLowerCase());
  }
  return { holders, users, complete: true };
}

/** Morpho position in loan-token units: [supplied, borrowed]. */
async function morphoPos(id: Hex, user: Address) {
  const [p, m] = await Promise.all([
    evm.readContract({ address: MORPHO, abi: morphoAbi, functionName: "position", args: [id, user] }),
    evm.readContract({ address: MORPHO, abi: morphoAbi, functionName: "market", args: [id] })
  ]);
  const pos = p as readonly bigint[], mk = m as readonly bigint[];
  const supplied = mk[1] > 0n ? (pos[0] * mk[0]) / mk[1] : 0n;
  const borrowed = mk[3] > 0n ? (pos[1] * mk[2] + mk[3] - 1n) / mk[3] : 0n;
  return [supplied, borrowed] as const;
}
const usd6 = (x: bigint) => Number(x) / 1e6;

/** One pass per UTC day (called from the 30-minute cron; later calls that day return at once). */
export async function runPoints() {
  if (!hasBlob() || (!AMPHORA_VAULT && !OWN_MARKETS.length)) return { skipped: "nothing to count" };
  const s = await readState();
  const day = new Date().toISOString().slice(0, 10);
  if (s.lastDay === day) return { skipped: "already counted today" };
  const head = await evm.getBlockNumber();
  const found = await scan(BigInt(s.lastBlock) + 1n, head);
  const skip = new Set([...TEAM, ...(AMPHORA_VAULT ? [AMPHORA_VAULT.toLowerCase()] : [])]);
  const cands = await readCandidates();
  s.vaultHolders = [...new Set([...s.vaultHolders, ...found.holders, ...cands])].filter((a) => !skip.has(a));
  s.marketUsers = [...new Set([...s.marketUsers, ...found.users, ...cands])].filter((a) => !skip.has(a));

  const add = (who: string, k: keyof typeof RATE, usd: number) => {
    if (skip.has(who) || !(usd >= MIN_USD)) return;
    const t = (s.points[who] ??= { vault: 0, supply: 0, borrow: 0, protect: 0, total: 0, days: 0 });
    const pts = usd * RATE[k];
    t[k] += pts; t.total += pts;
  };
  const before = new Map(Object.entries(s.points).map(([k, v]) => [k, v.total]));

  if (AMPHORA_VAULT) {
    const shares = await Promise.all(s.vaultHolders.map((a) => evm.readContract({ address: AMPHORA_VAULT as Address, abi: vaultAbi, functionName: "balanceOf", args: [a as Address] }).catch(() => 0n)));
    const assets = await Promise.all(shares.map((sh) => (sh > 0n ? evm.readContract({ address: AMPHORA_VAULT as Address, abi: vaultAbi, functionName: "convertToAssets", args: [sh] }).catch(() => 0n) : Promise.resolve(0n))));
    s.vaultHolders.forEach((a, i) => add(a, "vault", usd6(assets[i])));
  }
  for (const id of OWN_MARKETS) {
    const pos = await Promise.all(s.marketUsers.map((a) => morphoPos(id as Hex, a as Address).catch(() => [0n, 0n] as const)));
    s.marketUsers.forEach((a, i) => { add(a, "supply", usd6(pos[i][0])); add(a, "borrow", usd6(pos[i][1])); });
  }
  // Auto-protected Morpho loans: debt read on-chain; only dollar-stable loan markets count (their debt is in USD).
  const protectedLoans = (await readProtected().catch(() => [])).map((k) => k.split(":") as [Hex, Address]);
  const stableLoan = new Set<string>();
  for (const [id] of protectedLoans) {
    const mp = await evm.readContract({ address: MORPHO, abi: parseAbi(["function idToMarketParams(bytes32) view returns (address loanToken, address collateralToken, address oracle, address irm, uint256 lltv)"]), functionName: "idToMarketParams", args: [id] }).catch(() => null);
    if (mp && ["0xb88339cb7199b77e23db6e890353e22632ba630f", "0xb8ce59fc3717ada4c02eadf9682a9e934f625ebb"].includes((mp[0] as string).toLowerCase())) stableLoan.add(id.toLowerCase());
  }
  for (const [id, user] of protectedLoans) {
    if (!stableLoan.has(id.toLowerCase())) continue;
    const [, debt] = await morphoPos(id, user).catch(() => [0n, 0n] as const);
    add(user.toLowerCase(), "protect", usd6(debt));
  }
  for (const [k, v] of Object.entries(s.points)) if (v.total > (before.get(k) ?? 0)) v.days++;

  if (found.complete) s.lastBlock = head.toString();
  s.lastDay = day;
  await put(STATE, JSON.stringify(s), { access: "private", allowOverwrite: true, addRandomSuffix: false, contentType: "application/json" });
  return { day, wallets: Object.keys(s.points).length, holders: s.vaultHolders.length, marketUsers: s.marketUsers.length, protectedLoans: protectedLoans.length };
}

/** Points for one wallet, plus its rank, for the token page once it is live. */
export async function pointsOf(address: string) {
  const s = await readState();
  const list = Object.entries(s.points).sort((a, b) => b[1].total - a[1].total);
  const i = list.findIndex(([k]) => k === address.toLowerCase());
  return { address: address.toLowerCase(), points: i >= 0 ? list[i][1] : null, rank: i >= 0 ? i + 1 : null, wallets: list.length, asOf: s.lastDay || null };
}

export async function pointsTotals() {
  const s = await readState();
  const all = Object.values(s.points);
  return { wallets: all.length, total: all.reduce((a, t) => a + t.total, 0), asOf: s.lastDay || null };
}
