import { parseAbi } from "viem";
import type { Address } from "viem";
import { AAVE_MARKETS, dataProviderAbi } from "./aave";
import { LENDERS, loadLenderData } from "./rates";
import { evm } from "./onchain";
import { morphoVaults } from "./morphoApi";

/** Assets a user can supply through Amphora, with their DefiLlama symbol and HyperEVM token. */
const AMPHORA_VAULT = (process.env.NEXT_PUBLIC_AMPHORA_VAULT || "").toString();
export const LEND_ASSETS = {
  USDC: { llama: "USDC", address: "0xb88339CB7199b77E23DB6E890353E22632Ba630f" as Address, decimals: 6, native: false },
  USDT0: { llama: "USD₮0", address: "0xB8CE59FC3717ada4C02eaDF9682A9e934F625ebb" as Address, decimals: 6, native: false },
  HYPE: { llama: "WHYPE", address: "0x5555555555555555555555555555555555555555" as Address, decimals: 18, native: true },
  kHYPE: { llama: "KHYPE", address: "0xfD739d4e423301CE9385c1fb8850539D657C296D" as Address, decimals: 18, native: false },
  BTC: { llama: "UBTC", address: "0x9FDBdA0A5e284c32744D2f17Ee5c74B284993463" as Address, decimals: 8, native: false },
  ETH: { llama: "UETH", address: "0xBe6727B535545C67d5cAa73dEa54865B92CF7907" as Address, decimals: 18, native: false }
} as const;
export type LendAsset = keyof typeof LEND_ASSETS;
export type LendOffer = {
  lenderId: string; name: string; apy: number; tvlUsd: number; open: boolean; reason?: string;
  /** "pool" = HyperLend/HypurrFi supply; "vault" = a curated Morpho vault (ERC-4626). */
  kind: "pool" | "vault"; vault?: Address; logo?: string;
  /** USD that can still be deposited (vaults with caps). */
  roomUsd?: number;
  /** Share of supplied funds that could be withdrawn right now (pools: 1 − utilization; V1 vaults: free liquidity). */
  liquidShare?: number;
};

/** Below this share of withdrawable funds, a pool or vault is flagged as busy. */
export const BUSY_BELOW = 0.1;

const reserveDataAbi = parseAbi(["function getReserveData(address asset) view returns (uint256 unbacked, uint256 accruedToTreasuryScaled, uint256 totalAToken, uint256 totalStableDebt, uint256 totalVariableDebt, uint256 liquidityRate, uint256 variableBorrowRate, uint256 stableBorrowRate, uint256 averageStableBorrowRate, uint256 liquidityIndex, uint256 variableBorrowIndex, uint40 lastUpdateTimestamp)"]);
async function poolLiquidShare(lenderId: string, asset: Address): Promise<number | undefined> {
  try {
    const r = await evm.readContract({ address: AAVE_MARKETS[lenderId].dataProvider, abi: reserveDataAbi, functionName: "getReserveData", args: [asset] });
    const supply = Number(r[2]), debt = Number(r[3]) + Number(r[4]);
    return supply > 0 ? Math.max(0, 1 - debt / supply) : undefined;
  } catch { return undefined; }
}

const statusMemo = new Map<string, { at: number; open: boolean; reason?: string }>();
async function reserveOpen(lenderId: string, asset: Address) {
  const k = `${lenderId}:${asset}`;
  const hit = statusMemo.get(k);
  if (hit && Date.now() - hit.at < 5 * 60_000) return hit;
  const m = AAVE_MARKETS[lenderId];
  let v: { at: number; open: boolean; reason?: string };
  try {
    const [cfg, paused] = await Promise.all([
      evm.readContract({ address: m.dataProvider, abi: dataProviderAbi, functionName: "getReserveConfigurationData", args: [asset] }),
      evm.readContract({ address: m.dataProvider, abi: dataProviderAbi, functionName: "getPaused", args: [asset] }).catch(() => false)
    ]);
    const reason = !cfg[8] ? "inactive" : paused ? "paused" : cfg[9] ? "frozen" : undefined;
    v = { at: Date.now(), open: !reason, reason };
  } catch {
    // A failed read is not proof the market is closed: show it as open (the pre-sign simulation still stops a
    // deposit that would revert) and do not cache, so the next request reads again.
    return { at: Date.now(), open: true };
  }
  statusMemo.set(k, v);
  return v;
}

/** Supply offers for one asset across Aave-style lenders, best APY first, frozen markets last. */
export async function lendOffers(asset: LendAsset): Promise<LendOffer[]> {
  const a = LEND_ASSETS[asset];
  const rows = await loadLenderData();
  const out: LendOffer[] = [];
  for (const [project, lender] of Object.entries(LENDERS)) {
    if (!(lender.id in AAVE_MARKETS)) continue;
    const r = rows.filter((x) => x.project === project && x.symbol === a.llama).sort((x, y) => y.tvlUsd - x.tvlUsd)[0];
    if (!r || r.apyBase == null) continue;
    const [st, liquidShare] = await Promise.all([reserveOpen(lender.id, a.address), poolLiquidShare(lender.id, a.address)]);
    out.push({ lenderId: lender.id, name: lender.name, apy: r.apyBase, tvlUsd: r.tvlUsd, open: st.open, reason: st.reason, kind: "pool", liquidShare });
  }
  // Curated Morpho vaults that take this exact token (Felix, Gauntlet, MEV Capital…).
  const vaults = await morphoVaults().catch(() => []);
  for (const v of vaults) {
    // Amphora's own vault is listed from day one (new, so below the usual size floor).
    const own = !!AMPHORA_VAULT && v.address.toLowerCase() === AMPHORA_VAULT.toLowerCase();
    if (v.asset.address.toLowerCase() !== a.address.toLowerCase() || (!own && (v.tvlUsd < 100_000 || v.apy <= 0))) continue;
    const full = v.roomUsd != null && v.roomUsd < 10;
    out.push({ lenderId: `vault:${v.address}`, name: v.name, apy: v.apy, tvlUsd: v.tvlUsd, open: !full, reason: full ? (own ? "launch limit reached" : "vault is full (curator caps reached)") : undefined, kind: "vault", vault: v.address, logo: own ? "Amphora" : /felix/i.test(v.name) ? "Felix" : "Morpho", roomUsd: v.roomUsd, liquidShare: v.liquidShare });
  }
  return out.sort((x, y) => Number(y.open) - Number(x.open) || y.apy - x.apy);
}
