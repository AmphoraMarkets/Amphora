import { NextResponse } from "next/server";
import { formatUnits } from "viem";
import { evm } from "@/lib/onchain";
import { ADAPTIVE_IRM, COMMON_LLTVS, morphoCreateAbi, vaultPlan } from "@/lib/curator";
import { MORPHO, oracleAbi } from "@/lib/morpho";
import { morphoMarkets } from "@/lib/morphoApi";
import { loadRisk } from "@/lib/riskdata";

export const maxDuration = 60;

/**
 * Curator tools data.
 *  ?view=plan&asset=0x…&size=1000000 → Amphora's cap plan for a new vault in that asset (graded markets, depth caps).
 *  ?view=market&loan=0x…&collateral=0x… → enabled LLTVs, existing markets and oracles for the pair, each oracle's
 *  implied price, and Amphora's safe LTV / liquidation line for the collateral when it trades on Hyperliquid.
 */
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const addr = (k: string) => { const v = q.get(k) ?? ""; return /^0x[0-9a-fA-F]{40}$/.test(v) ? (v as `0x${string}`) : null; };
  try {
    if (q.get("view") === "plan") {
      const asset = addr("asset");
      if (!asset) return NextResponse.json({ error: "asset" }, { status: 400 });
      return NextResponse.json(await vaultPlan(Math.min(1e9, Math.max(10_000, Number(q.get("size") ?? 1_000_000))), asset), { headers: { "cache-control": "public, s-maxage=300" } });
    }
    const loan = addr("loan"), coll = addr("collateral");
    if (!loan || !coll) return NextResponse.json({ error: "loan and collateral" }, { status: 400 });
    const [mk, risk, lltvs] = await Promise.all([
      morphoMarkets(), loadRisk(14).catch(() => []),
      Promise.all(COMMON_LLTVS.map(async (l) => ({ lltv: l, enabled: await evm.readContract({ address: MORPHO, abi: morphoCreateAbi, functionName: "isLltvEnabled", args: [BigInt(Math.round(l * 1e4)) * 10n ** 14n] }).catch(() => false) })))
    ]);
    const pair = mk.filter((m) => m.loan.address.toLowerCase() === loan.toLowerCase() && m.collateral.address.toLowerCase() === coll.toLowerCase());
    const oracles = [...new Set(pair.map((m) => m.params.oracle))];
    const sample = pair[0];
    const priced = await Promise.all(oracles.map(async (o) => {
      const p = await evm.readContract({ address: o, abi: oracleAbi, functionName: "price" }).catch(() => null);
      // Morpho oracle price: loan units per collateral unit × 1e36 → loan tokens per collateral token.
      const implied = p != null && sample ? Number(formatUnits(p, 36 + sample.loan.decimals - sample.collateral.decimals)) : null;
      return { oracle: o, implied, markets: pair.filter((m) => m.params.oracle === o).length };
    }));
    const sym = sample?.collateral.symbol ?? "";
    const coin = /HYPE/i.test(sym) ? "HYPE" : /BTC/i.test(sym) ? "BTC" : /ETH/i.test(sym) ? "ETH" : null;
    const r = coin ? risk.find((x) => x.coin === coin) : null;
    return NextResponse.json({
      irm: ADAPTIVE_IRM, irmEnabled: await evm.readContract({ address: MORPHO, abi: morphoCreateAbi, functionName: "isIrmEnabled", args: [ADAPTIVE_IRM] }).catch(() => false),
      lltvs, oracles: priced, markets: pair.map((m) => ({ id: m.id, lltv: m.lltv, oracle: m.params.oracle, liquidityUsd: m.liquidityUsd, borrowApy: m.borrowApy })),
      risk: r ? { coin, mid: r.mid, safeLtv: r.safeLtv, liqThreshold: r.liqThreshold } : null
    }, { headers: { "cache-control": "public, s-maxage=120" } });
  } catch (e) { return NextResponse.json({ error: String((e as Error).message).slice(0, 200) }, { status: 502 }); }
}
