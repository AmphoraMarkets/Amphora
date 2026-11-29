"use client";
import { useQuery } from "@tanstack/react-query";
import type { LenderPosition } from "@/lib/aave";
import { priceOf } from "@/lib/aave";
import type { FelixTrove } from "@/lib/felix";
import type { MorphoPosition } from "@/lib/morpho";
import { SWAP_TOKENS } from "@/lib/swap";
import { usd } from "@/lib/format";

/**
 * What it would cost to close each loan right now by selling collateral for the debt on KyberSwap: the swap's loss
 * against fair value (price impact plus fees). Thin collateral costs more to exit; this shows it before a crash does.
 */
type Leg = { key: string; label: string; sell: string; sellAddr: `0x${string}`; buyAddr: `0x${string}`; decimals: number; amount: number; debtUsd: number };

const tok = (sym: string) => SWAP_TOKENS.find((t) => t.symbol.toUpperCase() === sym.toUpperCase() || (sym.toUpperCase() === "USD₮0" && t.symbol === "USDT0") || (sym.toUpperCase() === "HYPE" && t.symbol === "WHYPE") || (sym.toUpperCase() === "BTC" && t.symbol === "UBTC") || (sym.toUpperCase() === "ETH" && t.symbol === "UETH"));
const wei = (n: number, d: number) => BigInt(Math.floor(n * 10 ** Math.min(d, 12))) * 10n ** BigInt(Math.max(0, d - 12));

function legs(positions: LenderPosition[] = [], morpho: MorphoPosition[] = [], felix: FelixTrove[] = [], mids: Record<string, number>): Leg[] {
  const out: Leg[] = [];
  for (const p of positions) {
    if (!p.borrowed.length || p.debtUsd < 50) continue;
    const coll = p.supplied.filter((s) => s.collateral).map((s) => ({ s, usd: s.amount * priceOf(s.symbol, mids) })).sort((a, b) => b.usd - a.usd)[0];
    const debt = [...p.borrowed].sort((a, b) => b.amount * priceOf(b.symbol, mids) - a.amount * priceOf(a.symbol, mids))[0];
    const ti = coll && tok(coll.s.symbol), to = tok(debt.symbol);
    if (!coll || !ti || !to) continue;
    const px = priceOf(coll.s.symbol, mids);
    if (!(px > 0)) continue;
    out.push({ key: `aave:${p.id}`, label: `${p.name} · ${coll.s.symbol} → ${debt.symbol}`, sell: ti.symbol, sellAddr: ti.address, buyAddr: to.address, decimals: ti.decimals, amount: Math.min(coll.s.amount, (p.debtUsd / px) * 1.005), debtUsd: p.debtUsd });
  }
  for (const m of morpho) {
    if (m.debtUsd < 50) continue;
    const ti = tok(m.market.collateral.symbol), to = tok(m.market.loan.symbol);
    const px = m.market.collateral.priceUsd;
    if (!ti || !to || !(px > 0)) continue;
    out.push({ key: `morpho:${m.market.id}`, label: `Morpho · ${m.market.collateral.symbol} → ${m.market.loan.symbol}`, sell: ti.symbol, sellAddr: ti.address, buyAddr: to.address, decimals: ti.decimals, amount: Math.min(m.collateral, (m.debtUsd / px) * 1.005), debtUsd: m.debtUsd });
  }
  for (const t of felix) {
    if (t.debt < 50) continue;
    const ti = tok(t.branch), to = tok("feUSD");
    if (!ti || !to || !(t.price > 0)) continue;
    out.push({ key: `felix:${t.id}`, label: `Felix · ${t.branch} → feUSD`, sell: ti.symbol, sellAddr: ti.address, buyAddr: to.address, decimals: ti.decimals, amount: Math.min(t.coll, (t.debt / t.price) * 1.005), debtUsd: t.debt });
  }
  return out.slice(0, 8);
}

export default function ExitCost({ positions, morpho, felix, mids }: { positions?: LenderPosition[]; morpho?: MorphoPosition[]; felix?: FelixTrove[]; mids: Record<string, number> }) {
  const ls = legs(positions, morpho, felix, mids);
  const q = useQuery({
    queryKey: ["exit-cost", ls.map((l) => `${l.key}:${l.amount.toPrecision(3)}`).join("|")],
    enabled: ls.length > 0,
    staleTime: 120_000,
    queryFn: async () => Promise.all(ls.map(async (l) => {
      const r = await fetch(`/api/swap/quote?tokenIn=${l.sellAddr}&tokenOut=${l.buyAddr}&amountIn=${wei(l.amount, l.decimals)}`);
      if (!r.ok) return { l, inUsd: 0, outUsd: 0, ok: false };
      const j = (await r.json()) as { routeSummary: { amountInUsd: string; amountOutUsd: string } };
      return { l, inUsd: Number(j.routeSummary.amountInUsd), outUsd: Number(j.routeSummary.amountOutUsd), ok: true };
    }))
  });
  if (!ls.length) return null;
  return (
    <div className="card" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 8 }}>
        <div className="label">Cost to close now</div>
        <span style={{ fontSize: 12, color: "var(--muted)" }}>sell collateral for the debt on KyberSwap</span>
      </div>
      {q.isLoading && <div className="shim" style={{ height: 60, borderRadius: 14 }} />}
      {q.data?.map(({ l, inUsd, outUsd, ok }) => {
        const cost = inUsd - outUsd, pct = inUsd > 0 ? cost / inUsd : 0;
        const color = !ok ? "var(--err-fg)" : pct > 0.03 ? "var(--err-fg)" : pct > 0.01 ? "var(--warn-fg)" : "var(--ok-fg)";
        return (
          <div key={l.key} style={{ display: "grid", gridTemplateColumns: "1fr auto", gap: "2px 12px", alignItems: "center" }}>
            <span style={{ fontSize: 14, fontWeight: 600 }}>{l.label}</span>
            <span className="num" style={{ fontSize: 15, fontWeight: 700, color }}>{ok ? `${(pct * 100).toFixed(2)}%` : "no route"}</span>
            <span className="num" style={{ fontSize: 12, color: "var(--muted)", gridColumn: "1 / -1" }}>
              {ok ? <>Sell {l.amount.toLocaleString("en-US", { maximumFractionDigits: l.decimals > 6 ? 4 : 2 })} {l.sell} ({usd(inUsd)}) to cover {usd(l.debtUsd)} debt · loses about {usd(Math.max(0, cost))} to price impact and fees{pct > 0.03 ? " · thin exit: close in parts or ahead of a fall" : ""}</> : "KyberSwap found no route for this size right now."}
            </span>
          </div>
        );
      })}
      <span style={{ fontSize: 12, color: "var(--muted)", lineHeight: 1.5 }}>A liquidation sells the same collateral, plus a penalty, usually into a falling market; this cost is the floor of what exiting takes today. Repay with collateral runs the same swap in safe rounds.</span>
    </div>
  );
}
