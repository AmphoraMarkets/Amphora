"use client";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { FELIX, delegateAbi, hintHelpersAbi, type FelixTrove } from "@/lib/felix";
import type { TroveRisk } from "@/lib/felixRedemption";
import { pct, usd } from "@/lib/format";
import { Notice, Sheet, StepList } from "./Sheet";
import { useSteps } from "./useSteps";

const LEVEL = { high: ["High", "var(--err-bg)", "var(--err-fg)"], medium: ["Medium", "var(--warn-bg)", "var(--warn-fg)"], low: ["Low", "var(--ok-bg)", "var(--ok-fg)"] } as const;

export function useRedemption(t: FelixTrove) {
  return useQuery({ queryKey: ["redemption", t.branch, t.id], staleTime: 300_000, queryFn: async () => { const r = await fetch(`/api/felix/redemption?branch=${t.branch}&id=${t.id}`); return r.ok ? ((await r.json()) as TroveRisk) : null; } });
}

/** One line on the trove card: redemption risk and debt in front. */
export function RedemptionLine({ trove, onOpen }: { trove: FelixTrove; onOpen: () => void }) {
  const q = useRedemption(trove);
  if (!q.data) return null;
  const [l, bg, fg] = LEVEL[q.data.level];
  return (
    <button onClick={onOpen} style={{ border: 0, background: "var(--surface-2)", borderRadius: 12, padding: "8px 10px", display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, cursor: "pointer", color: "var(--ink)", fontSize: 13, textAlign: "left" }}>
      <span>Redemption risk <span className="pill" style={{ background: bg, color: fg, marginLeft: 4 }}>{l}</span></span>
      <span className="num" style={{ color: "var(--muted)" }}>{usd(q.data.ahead, true)} in front ({pct(q.data.aheadShare, 0)}) · Auto-rate</span>
    </button>
  );
}

/**
 * Redemption risk and auto-rate for a Felix trove. Auto-rate makes Amphora's keeper the trove's interest delegate,
 * a Liquity V2 role limited on-chain to the min and max rate chosen here; the keeper keeps the chosen share of the
 * branch's debt in front of the trove.
 */
export default function FelixAutoRate({ trove: t, onClose }: { trove: FelixTrove; onClose: () => void }) {
  const tx = useSteps(undefined, "borrow");
  const q = useRedemption(t);
  const dlg = useQuery({ queryKey: ["auto-rate-delegate"], queryFn: async () => ((await (await fetch("/api/felix/auto-rate")).json()) as { delegate: `0x${string}` | null }).delegate });
  const [target, setTarget] = useState(0.15);
  const [min, setMin] = useState(0.5);
  const [max, setMax] = useState(12);
  const r = q.data;
  const sugg = r?.suggest.find((s) => s.share === Math.round(target * 10) / 10)?.rate ?? r?.suggest[0].rate ?? t.rate;
  const start = Math.min(max / 100, Math.max(min / 100, sugg));
  async function go() {
    if (!dlg.data || !r) return;
    const b = FELIX.branches[t.branch];
    const newRate = BigInt(Math.round(start * 1e6)) * 10n ** 12n;
    const ok = await tx.run([{ key: "go", label: `Let Amphora manage the rate between ${min}% and ${max}% (starting at ${(start * 100).toFixed(1)}%)` }], async ({ send, client }) => {
      const fee = await client.readContract({ address: FELIX.hintHelpers, abi: hintHelpersAbi, functionName: "predictAdjustInterestRateUpfrontFee", args: [b.collIndex, BigInt(t.id), newRate] });
      await send("go", { address: b.bo, abi: delegateAbi, functionName: "setInterestIndividualDelegate", args: [BigInt(t.id), dlg.data!, BigInt(Math.round(min * 1e4)) * 10n ** 12n, BigInt(Math.round(max * 1e4)) * 10n ** 12n, newRate, 0n, 0n, (fee * 105n) / 100n + 1n, 7n * 86_400n] });
    }, () => t.debt);
    if (ok) await fetch("/api/felix/auto-rate", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ branch: t.branch, id: t.id, targetShare: target }) }).catch(() => null);
  }
  async function stop() {
    await tx.run([{ key: "go", label: "Stop auto-rate (remove the delegate)" }], async ({ send }) => {
      await send("go", { address: FELIX.branches[t.branch].bo, abi: delegateAbi, functionName: "removeInterestIndividualDelegate", args: [BigInt(t.id)] });
    }, () => t.debt);
  }
  return (
    <Sheet title="Redemption risk" onClose={onClose} locked={tx.running}>
      {!r ? <div className="shim" style={{ height: 160, borderRadius: 16 }} /> : (
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <p style={{ margin: 0, fontSize: 14, lineHeight: 1.6, color: "var(--ink-2)" }}>Anyone can swap feUSD for {t.branch} at face value, and Felix takes it from the troves with the lowest rates first. You have <b>{usd(r.ahead, true)}</b> of debt in front of you ({pct(r.aheadShare, 1)} of the branch). A redemption repays part of your debt with your collateral: you do not lose value, but you lose that exposure and may owe tax on the sale.</p>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 8 }}>
            {[["Your rate", pct(r.rate, 2)], ["Place in line", `${r.rank} of ${r.of}`], ["Risk", LEVEL[r.level][0]]].map(([k, v]) => <div key={k} style={{ background: "var(--surface-2)", borderRadius: 12, padding: "8px 10px" }}><div style={{ fontSize: 11, color: "var(--muted)" }}>{k}</div><div className="num" style={{ fontSize: 15, fontWeight: 600 }}>{v}</div></div>)}
          </div>
          <div className="label">Rate for more cover</div>
          {r.suggest.map((s) => <div key={s.share} className="num" style={{ fontSize: 13, display: "flex", justifyContent: "space-between" }}><span>{pct(s.share, 0)} of the branch in front</span><b>{pct(s.rate, 1)}</b></div>)}
          <div className="label">Auto-rate</div>
          <div role="group" style={{ display: "flex", gap: 6 }}>{[0.1, 0.2, 0.3].map((s) => <button key={s} onClick={() => setTarget(s)} aria-pressed={Math.abs(target - s) < 0.01} className={Math.abs(target - s) < 0.01 ? "btn btn-dark" : "btn btn-ghost"} style={{ minHeight: 36, fontSize: 13 }}>Keep {pct(s, 0)} in front</button>)}</div>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
            <label style={{ fontSize: 12, color: "var(--muted)" }}>Never below (%)<input className="num" style={{ width: "100%", padding: "8px 10px", borderRadius: 10, border: "1px solid var(--line)", background: "var(--surface)", color: "var(--ink)" }} type="number" step={0.1} min={0.5} value={min} onChange={(e) => setMin(Number(e.target.value))} /></label>
            <label style={{ fontSize: 12, color: "var(--muted)" }}>Never above (%)<input className="num" style={{ width: "100%", padding: "8px 10px", borderRadius: 10, border: "1px solid var(--line)", background: "var(--surface)", color: "var(--ink)" }} type="number" step={0.5} min={1} value={max} onChange={(e) => setMax(Number(e.target.value))} /></label>
          </div>
          <Notice tone="ok">Amphora&apos;s keeper becomes this trove&apos;s interest delegate: it can only change the rate, only between your min and max, at most once a week unless redemptions get close. It cannot touch your collateral or debt. Checked every 30 minutes; no Amphora fee (Felix charges its usual fee only for early changes).</Notice>
          <StepList steps={tx.steps} />
          {tx.error && <Notice tone="error">{tx.error}</Notice>}
          {tx.done && <Notice tone="ok">Auto-rate is on.</Notice>}
          <button className="btn btn-dark" style={{ minHeight: 50 }} disabled={!dlg.data || tx.running || min >= max} onClick={go}>{!dlg.data ? "Auto-rate is not live yet" : tx.running ? "Confirm in your wallet…" : `Turn on auto-rate (start at ${(start * 100).toFixed(1)}%)`}</button>
          <button className="btn btn-ghost" disabled={tx.running} onClick={stop}>Stop auto-rate</button>
        </div>
      )}
    </Sheet>
  );
}
