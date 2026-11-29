import { parseAbi, type Address } from "viem";
import { evm } from "./onchain";

/**
 * Euler v2 (EVK) on HyperEVM. The vault list comes from Euler's public v3 API; borrow LTVs, liquidity and rates are
 * read from the vaults themselves, so a vault that stops lending (borrow LTV 0) shows as closed right away.
 */
const API = "https://v3.euler.finance/v3/evk/vaults?chainId=999&limit=200";
const evkAbi = parseAbi([
  "function LTVList() view returns (address[])",
  "function LTVBorrow(address collateral) view returns (uint16)",
  "function LTVLiquidation(address collateral) view returns (uint16)",
  "function asset() view returns (address)",
  "function cash() view returns (uint256)"
]);
type ApiVault = { address: Address; symbol: string; asset: { address: Address; symbol: string; decimals: number }; borrowApy: number | null; totalSupplyUsd: number | null; totalAssets: string; visibility?: { status: string } };
export type EulerQuote = { vault: Address; symbol: string; collateralVault: Address; borrowApy: number; ltvBorrow: number; ltvLiq: number; liquidityUsd: number; open: boolean };

let listMemo: { at: number; v: ApiVault[] } | null = null;
async function vaults(): Promise<ApiVault[]> {
  if (listMemo && Date.now() - listMemo.at < 10 * 60_000) return listMemo.v;
  const r = await fetch(API, { cache: "no-store", signal: AbortSignal.timeout(8000) });
  const j = (await r.json()) as ApiVault[] | { data: ApiVault[] };
  const v = (Array.isArray(j) ? j : j.data ?? []).filter((x) => x.visibility?.status !== "warning");
  listMemo = { at: Date.now(), v };
  return v;
}

/** Best Euler borrow vault for a collateral → loan pair, or null when Euler has none. */
export async function eulerQuote(collateral: Address, loan: Address, loanPriceUsd = 1): Promise<EulerQuote | null> {
  const all = await vaults();
  const borrowVaults = all.filter((v) => v.asset.address.toLowerCase() === loan.toLowerCase() && (v.totalSupplyUsd ?? 0) > 1000);
  const out: EulerQuote[] = [];
  await Promise.all(borrowVaults.map(async (bv) => {
    const list = await evm.readContract({ address: bv.address, abi: evkAbi, functionName: "LTVList" }).catch(() => [] as readonly Address[]);
    const assets = await Promise.all(list.map((c) => evm.readContract({ address: c, abi: evkAbi, functionName: "asset" }).catch(() => null)));
    const i = assets.findIndex((a) => a?.toLowerCase() === collateral.toLowerCase());
    if (i < 0) return;
    const cv = list[i];
    const [b, l, cash] = await Promise.all([
      evm.readContract({ address: bv.address, abi: evkAbi, functionName: "LTVBorrow", args: [cv] }),
      evm.readContract({ address: bv.address, abi: evkAbi, functionName: "LTVLiquidation", args: [cv] }),
      evm.readContract({ address: bv.address, abi: evkAbi, functionName: "cash" })
    ]);
    out.push({ vault: bv.address, symbol: bv.symbol, collateralVault: cv, borrowApy: bv.borrowApy ?? 0, ltvBorrow: b / 1e4, ltvLiq: l / 1e4, liquidityUsd: (Number(cash) / 10 ** bv.asset.decimals) * loanPriceUsd, open: b > 0 && cash > 0n });
  }));
  return out.sort((x, y) => Number(y.open) - Number(x.open) || y.liquidityUsd - x.liquidityUsd)[0] ?? null;
}
