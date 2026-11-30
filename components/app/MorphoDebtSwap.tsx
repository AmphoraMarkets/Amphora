"use client";
import { useMemo, useState } from "react";
import { useAccount } from "wagmi";
import { useQuery } from "@tanstack/react-query";
import { MIGRATOR, MORPHO, migratorAbi, morphoAbi, toParams, type MorphoMarket, type MorphoPosition } from "@/lib/morpho";
import { sizeDebtSwap } from "@/lib/debtSwap";
import { pct, usd } from "@/lib/format";
import { Notice, Sheet, StepList } from "./Sheet";
import { useSteps } from "./useSteps";

const MIN_HF = 1.15;

export async function quoteOut(tokenIn: string, tokenOut: string, amountIn: bigint) {
  const q = await fetch(`/api/swap/quote?tokenIn=${tokenIn}&tokenOut=${tokenOut}&amountIn=${amountIn}`).then((r) => r.json());
  if (!q.routeSummary) throw new Error(q.error ?? "No swap route");
  return BigInt(q.routeSummary.amountOut);
}
export function builder(sender: string) {
  return async (tokenIn: string, tokenOut: string, amountIn: bigint, slippageBps: number) => {
    const q = await fetch(`/api/swap/quote?tokenIn=${tokenIn}&tokenOut=${tokenOut}&amountIn=${amountIn}`).then((r) => r.json());
    if (!q.routeSummary) throw new Error(q.error ?? "No swap route");
    const b = await fetch("/api/swap/build", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ routeSummary: q.routeSummary, sender, slippageBps }) }).then((r) => r.json());
    if (!b.data) throw new Error(b.error ?? "Could not build swap");
    return { data: b.data as `0x${string}`, amountOut: BigInt(b.amountOut) };
  };
}

/**
 * Change what a Morpho loan is owed in (e.g. USDC → USD₮0) without touching the collateral: AmphoraMigrator flash-
 * borrows the old debt, closes the position, reopens it in the market with the same collateral and the new loan token,
 * borrows just enough of the new token and swaps it to repay. Anything left over comes back in the old token.
 */
export default function MorphoDebtSwap({ pos: p, onClose, onDone }: { pos: MorphoPosition; onClose: () => void; onDone: () => void }) {
  const { address } = useAccount();
  const tx = useSteps(undefined, "borrow");
  const mk = useQuery({ queryKey: ["morpho-markets"], queryFn: async () => ((await (await fetch("/api/morpho")).json()) as { markets?: MorphoMarket[] }).markets ?? [], staleTime: 60_000 });
  const targets = useMemo(() => (mk.data ?? [])
    .filter((m) => m.collateral.address.toLowerCase() === p.market.collateral.address.toLowerCase() && m.loan.address.toLowerCase() !== p.market.loan.address.toLowerCase() && /USD|feUSD/i.test(m.loan.symbol) === /USD/i.test(p.market.loan.symbol) && m.liquidityUsd > p.debtUsd * 1.1)
    .map((m) => ({ m, hf: (p.collateralUsd * m.lltv) / Math.max(1e-9, p.debtUsd * 1.01) }))
    .sort((a, b) => a.m.borrowApy - b.m.borrowApy), [mk.data, p]);
  const [sel, setSel] = useState<string | null>(null);
  const t = targets.find((x) => x.m.id === sel) ?? targets[0];
  const blocked = !MIGRATOR ? "Not live yet" : !t ? (mk.isLoading ? "Loading markets…" : "No market can take this debt") : t.hf < MIN_HF ? `Health would be ${t.hf.toFixed(2)}, below ${MIN_HF}` : null;
  const plan = [
    { key: "auth", label: "Allow Amphora's migrator on Morpho" },
    { key: "swap", label: `Swap debt: ${p.market.loan.symbol} → ${t?.m.loan.symbol ?? ""}` },
    { key: "revoke", label: "Remove the migrator's permission" }
  ];
  const [cost, setCost] = useState<string | null>(null);

  async function go() {
    if (!address || !t || !MIGRATOR) return;
    const mg = MIGRATOR;
    const ok = await tx.run(plan, async ({ client, send, skip }) => {
      const [, , tba, tbs] = await client.readContract({ address: MORPHO, abi: morphoAbi, functionName: "market", args: [p.market.id as `0x${string}`] });
      const pos = await client.readContract({ address: MORPHO, abi: morphoAbi, functionName: "position", args: [p.market.id as `0x${string}`, address] });
      const debt = (BigInt(pos[1]) * (BigInt(tba) + 1n)) / (BigInt(tbs) + 1_000_000n) + 1n;
      const s = await sizeDebtSwap(p.market.loan.address, t.m.loan.address, debt, quoteOut, builder(mg));
      setCost(`${(Number(s.maxBorrow) / 10 ** t.m.loan.decimals).toLocaleString(undefined, { maximumFractionDigits: 2 })} ${t.m.loan.symbol}`);
      const authed = await client.readContract({ address: MORPHO, abi: morphoAbi, functionName: "isAuthorized", args: [address, mg] });
      if (authed) skip("auth"); else await send("auth", { address: MORPHO, abi: morphoAbi, functionName: "setAuthorization", args: [mg, true] });
      await send("swap", { address: mg, abi: migratorAbi, functionName: "morphoDebtSwap", args: [toParams(p.market.params), toParams(t.m.params), s.maxBorrow, s.swapData] });
      await send("revoke", { address: MORPHO, abi: morphoAbi, functionName: "setAuthorization", args: [mg, false] });
    }, () => p.debtUsd, { batch: true });
    if (ok) onDone();
  }

  return (
    <Sheet title="Swap debt, keep the collateral" onClose={onClose} locked={tx.running}>
      {!tx.steps.length && (
        <>
          <div style={{ fontSize: 14, color: "var(--ink-2)" }}>Now: {p.debt.toLocaleString(undefined, { maximumFractionDigits: 2 })} {p.market.loan.symbol} at {pct(p.market.borrowApy / 100, 2)}, backed by {p.market.collateral.symbol}</div>
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            {mk.isLoading && <div className="shim" style={{ height: 56, borderRadius: 14 }} />}
            {targets.slice(0, 5).map((x) => (
              <button key={x.m.id} onClick={() => setSel(x.m.id)} aria-pressed={t?.m.id === x.m.id} style={{ textAlign: "left", border: 0, cursor: "pointer", borderRadius: 14, padding: "10px 12px", background: t?.m.id === x.m.id ? "var(--ok-bg)" : "var(--surface-2)", color: "var(--ink)" }}>
                <div style={{ display: "flex", justifyContent: "space-between", fontWeight: 600 }}><span>Owe {x.m.loan.symbol}</span><span className="num">{pct(x.m.borrowApy / 100, 2)}</span></div>
                <div className="num" style={{ fontSize: 12, color: "var(--muted)" }}>{x.m.collateral.symbol}/{x.m.loan.symbol} · liq. LTV {pct(x.m.lltv, 0)} · {usd(x.m.liquidityUsd, true)} free · health after ≈ {x.hf.toFixed(2)}</div>
              </button>
            ))}
          </div>
          <Notice tone="warn">One transaction: the old {p.market.loan.symbol} debt is flash-repaid, your {p.market.collateral.symbol} moves to the new market, and just enough {t?.m.loan.symbol ?? "new token"} is borrowed and swapped on KyberSwap (0.5% limit) to cover it. Any surplus comes back to you in {p.market.loan.symbol}. The last step removes the migrator&apos;s permission.</Notice>
        </>
      )}
      <StepList steps={tx.steps} />
      {tx.error && <Notice tone="error">{tx.error}</Notice>}
      {tx.done && <Notice tone="ok">Done. You now owe {cost ?? t?.m.loan.symbol} on {t?.m.collateral.symbol}/{t?.m.loan.symbol}.</Notice>}
      {tx.done ? <button onClick={onClose} className="btn btn-dark" style={{ minHeight: 50 }}>Close</button> : (
        <button onClick={go} disabled={!!blocked || tx.running} className="btn btn-dark" style={{ minHeight: 50, opacity: blocked || tx.running ? 0.55 : 1 }}>{tx.running ? "Confirm in your wallet…" : blocked ?? (tx.error ? "Try again" : "Swap debt · 3 steps")}</button>
      )}
      {MIGRATOR && <p style={{ margin: 0, fontSize: 12, color: "var(--muted)" }}>Migrator <a href={`https://hyperevmscan.io/address/${MIGRATOR}`} target="_blank" rel="noopener noreferrer" className="num">{MIGRATOR.slice(0, 8)}…</a>, open source in the Amphora repo.</p>}
    </Sheet>
  );
}
