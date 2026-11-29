"use client";
import { useMemo, useState } from "react";
import { useAccount } from "wagmi";
import { useQuery } from "@tanstack/react-query";
import { MORPHO, MORPHO_SWAP, morphoAbi, morphoSwapAbi, toParams, type MorphoMarket, type MorphoPosition } from "@/lib/morpho";
import { pct, usd } from "@/lib/format";
import { Notice, Sheet, StepList } from "./Sheet";
import { useSteps } from "./useSteps";

const MIN_HF = 1.15;

async function route(tokenIn: string, tokenOut: string, amountIn: bigint, sender: string) {
  const q = await fetch(`/api/swap/quote?tokenIn=${tokenIn}&tokenOut=${tokenOut}&amountIn=${amountIn}`).then((r) => r.json());
  if (!q.routeSummary) throw new Error(q.error ?? "No swap route");
  const b = await fetch("/api/swap/build", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ routeSummary: q.routeSummary, sender, slippageBps: 50 }) }).then((r) => r.json());
  if (!b.data) throw new Error(b.error ?? "Could not build swap");
  return b as { data: `0x${string}`; amountOut: string };
}

/**
 * Move a whole Morpho loan to a market with another collateral in one signature: AmphoraMorphoSwap flash-borrows the
 * debt from Morpho, closes the old position, swaps the collateral on KyberSwap, opens the new one and borrows to repay.
 */
export default function MorphoCollateralSwap({ pos: p, onClose, onDone }: { pos: MorphoPosition; onClose: () => void; onDone: () => void }) {
  const { address } = useAccount();
  const tx = useSteps(undefined, "borrow");
  const mk = useQuery({ queryKey: ["morpho-markets"], queryFn: async () => ((await (await fetch("/api/morpho")).json()) as { markets?: MorphoMarket[] }).markets ?? [], staleTime: 60_000 });
  const targets = useMemo(() => (mk.data ?? [])
    .filter((m) => m.loan.address.toLowerCase() === p.market.loan.address.toLowerCase() && m.collateral.address.toLowerCase() !== p.market.collateral.address.toLowerCase() && m.liquidityUsd > p.debtUsd * 1.05)
    .map((m) => ({ m, hf: (p.collateralUsd * 0.99 * m.lltv) / Math.max(1e-9, p.debtUsd) }))
    .sort((a, b) => b.m.liquidityUsd - a.m.liquidityUsd), [mk.data, p]);
  const [sel, setSel] = useState<string | null>(null);
  const t = targets.find((x) => x.m.id === sel) ?? targets[0];
  const blocked = !MORPHO_SWAP ? "Not live yet" : !t ? (mk.isLoading ? "Loading markets…" : "No other market can take this loan") : t.hf < MIN_HF ? `Health would be ${t.hf.toFixed(2)}, below ${MIN_HF}` : null;
  const plan = [
    { key: "auth", label: "Allow the swap helper on Morpho" },
    { key: "swap", label: `Move loan: ${p.market.collateral.symbol} → ${t?.m.collateral.symbol ?? ""}` },
    { key: "revoke", label: "Remove the helper's permission" }
  ];

  async function go() {
    if (!address || !t || !MORPHO_SWAP) return;
    const helper = MORPHO_SWAP;
    const ok = await tx.run(plan, async ({ client, send, skip }) => {
      const coll = (await client.readContract({ address: MORPHO, abi: morphoAbi, functionName: "position", args: [p.market.id as `0x${string}`, address] }))[2];
      const r = await route(p.market.collateral.address, t.m.collateral.address, coll, helper);
      const minOut = (BigInt(r.amountOut) * 995n) / 1000n;
      const authed = await client.readContract({ address: MORPHO, abi: morphoAbi, functionName: "isAuthorized", args: [address, helper] });
      if (authed) skip("auth"); else await send("auth", { address: MORPHO, abi: morphoAbi, functionName: "setAuthorization", args: [helper, true] });
      await send("swap", { address: helper, abi: morphoSwapAbi, functionName: "swapCollateral", args: [toParams(p.market.params), toParams(t.m.params), r.data, minOut] });
      await send("revoke", { address: MORPHO, abi: morphoAbi, functionName: "setAuthorization", args: [helper, false] });
    }, () => p.collateralUsd, { batch: true });
    if (ok) onDone();
  }

  return (
    <Sheet title="Swap collateral in one go" onClose={onClose} locked={tx.running}>
      {!tx.steps.length && (
        <>
          <div style={{ fontSize: 14, color: "var(--ink-2)" }}>Now: {p.collateral.toLocaleString(undefined, { maximumFractionDigits: 4 })} {p.market.collateral.symbol} backing {p.debt.toLocaleString(undefined, { maximumFractionDigits: 2 })} {p.market.loan.symbol}</div>
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            {mk.isLoading && <div className="shim" style={{ height: 56, borderRadius: 14 }} />}
            {targets.slice(0, 5).map((x) => (
              <button key={x.m.id} onClick={() => setSel(x.m.id)} aria-pressed={t?.m.id === x.m.id} style={{ textAlign: "left", border: 0, cursor: "pointer", borderRadius: 14, padding: "10px 12px", background: t?.m.id === x.m.id ? "var(--ok-bg)" : "var(--surface-2)", color: "var(--ink)" }}>
                <div style={{ display: "flex", justifyContent: "space-between", fontWeight: 600 }}><span>{x.m.collateral.symbol}/{x.m.loan.symbol}</span><span className="num">{pct(x.m.borrowApy / 100, 2)}</span></div>
                <div className="num" style={{ fontSize: 12, color: "var(--muted)" }}>liq. LTV {pct(x.m.lltv, 0)} · {usd(x.m.liquidityUsd, true)} free · health after ≈ {x.hf.toFixed(2)}</div>
              </button>
            ))}
          </div>
          <Notice tone="warn">One transaction moves the whole loan: debt is flash-borrowed from Morpho, the old position is closed, {p.market.collateral.symbol} is swapped on KyberSwap (0.5% slippage limit) and the new position opens with the same debt. You allow Amphora&apos;s helper contract on Morpho for this and the last step removes that permission.</Notice>
        </>
      )}
      <StepList steps={tx.steps} />
      {tx.error && <Notice tone="error">{tx.error}</Notice>}
      {tx.done && <Notice tone="ok">Done. Your loan now sits on {t?.m.collateral.symbol}/{t?.m.loan.symbol}.</Notice>}
      {tx.done ? <button onClick={onClose} className="btn btn-dark" style={{ minHeight: 50 }}>Close</button> : (
        <button onClick={go} disabled={!!blocked || tx.running} className="btn btn-dark" style={{ minHeight: 50, opacity: blocked || tx.running ? 0.55 : 1 }}>{tx.running ? "Confirm in your wallet…" : blocked ?? (tx.error ? "Try again" : "Swap collateral · 3 steps")}</button>
      )}
      {MORPHO_SWAP && <p style={{ margin: 0, fontSize: 12, color: "var(--muted)" }}>Helper <a href={`https://hyperevmscan.io/address/${MORPHO_SWAP}`} target="_blank" rel="noopener noreferrer" className="num">{MORPHO_SWAP.slice(0, 8)}…</a>, open source in the Amphora repo.</p>}
    </Sheet>
  );
}
