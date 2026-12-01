import { createPublicClient, createWalletClient, http, keccak256, parseAbi, toBytes, type Address } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { elysium } from "./chains";
import type { RiskRow, Tier } from "./risk";

/** Amphora's on-chain safe-LTV oracle on Elysium. Address comes from env once deployed. */
export const RISK_ORACLE = (process.env.NEXT_PUBLIC_RISK_ORACLE ?? "") as Address | "";
export const riskOracleAbi = parseAbi([
  "struct Risk { uint16 safeLtvBps; uint16 liqBps; uint8 tier; uint64 bidDepth2Usd; uint40 updatedAt; }",
  "function post(bytes32[] ids, Risk[] values)",
  "function latest(bytes32 id) view returns (Risk)",
  "function safeLtvBps(bytes32 id, uint256 maxAge) view returns (uint16)",
  "function key(string symbol) pure returns (bytes32)",
  "function updater() view returns (address)"
]);
const TIER: Record<Tier, number> = { "Too thin": 0, Thin: 1, Moderate: 2, Deep: 3 };
export const assetKey = (symbol: string) => keccak256(toBytes(symbol));

/** Posts current limits for the main markets (plus kHYPE at HYPE x 0.9). Skips if not configured or unfunded. */
export async function postRisk(rows: RiskRow[]) {
  const key = process.env.ORACLE_UPDATER_KEY as `0x${string}` | undefined;
  if (!key || !RISK_ORACLE) return { skipped: "not configured" };
  const account = privateKeyToAccount(key);
  const pub = createPublicClient({ chain: elysium, transport: http(process.env.ELYSIUM_RPC || undefined) });
  const bal = await pub.getBalance({ address: account.address });
  if (bal < 10n ** 14n) return { skipped: "updater has no gas" };
  const { ids, values, count } = buildPost(rows);
  const wallet = createWalletClient({ chain: elysium, transport: http(process.env.ELYSIUM_RPC || undefined), account });
  const hash = await wallet.writeContract({ address: RISK_ORACLE as Address, abi: riskOracleAbi, functionName: "post", args: [ids, values] });
  return { posted: count, hash };
}

export function buildPost(rows: RiskRow[]) {
  const pick = rows.slice(0, 10);
  const entries = pick.map((r) => ({ symbol: r.coin, ltv: r.safeLtv, liq: r.liqThreshold, tier: r.tier, depth: r.depth.find((d) => d.band === 0.02)?.bidUsd ?? 0 }));
  const hype = pick.find((r) => r.coin === "HYPE");
  if (hype) entries.push({ symbol: "kHYPE", ltv: hype.safeLtv * 0.9, liq: hype.liqThreshold * 0.9, tier: hype.tier, depth: hype.depth.find((d) => d.band === 0.02)?.bidUsd ?? 0 });
  const ids = entries.map((e) => assetKey(e.symbol));
  const values = entries.map((e) => {
    const ltv = Math.round(e.ltv * 10_000);
    return { safeLtvBps: ltv, liqBps: ltv === 0 ? 0 : Math.max(ltv + 1, Math.min(9_999, Math.round(e.liq * 10_000))), tier: TIER[e.tier] ?? 0, bidDepth2Usd: BigInt(Math.round(e.depth)), updatedAt: 0 };
  });
  return { ids, values, count: entries.length };
}
