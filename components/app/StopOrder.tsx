"use client";
import { useState } from "react";
import { useAccount, usePublicClient } from "wagmi";
import { useQuery } from "@tanstack/react-query";
import type { Hex } from "viem";
import { MORPHO, STOPS, morphoAbi, oracleAbi, stopsAbi, toParams, type MorphoPosition } from "@/lib/morpho";
import { usd } from "@/lib/format";
import { Notice, Sheet, StepList } from "./Sheet";
import { useSteps } from "./useSteps";

/** Reads a loan's stop/take order, the market oracle price and whether AmphoraStops is authorized. */
export function useStop(pos: MorphoPosition) {
  const { address } = useAccount();
  const client = usePublicClient();
  const q = useQuery({
    queryKey: ["stop", pos.market.id, address],
    enabled: !!address && !!client && !!STOPS,
    queryFn: async () => {
      const [o, auth, px] = await Promise.all([
        client!.readContract({ address: STOPS as `0x${string}`, abi: stopsAbi, functionName: "orders", args: [address!, pos.market.id as Hex] }),
        client!.readContract({ address: MORPHO, abi: morphoAbi, functionName: "isAuthorized", args: [address!, STOPS as `0x${string}`] }),
        client!.readContract({ address: pos.market.params.oracle, abi: oracleAbi, functionName: "price" })
      ]);
      // Oracle units per USD of collateral price, to convert the user's dollar prices to on-chain triggers and back.
      const perUsd = Number(px) / Math.max(1e-9, pos.market.collateral.priceUsd);
      return { stopUsd: o[0] ? Number(o[0]) / perUsd : 0, takeUsd: o[1] ? Number(o[1]) / perUsd : 0, slippage: o[2] / 100, active: o[3] && auth, auth, perUsd };
    }
  });
  return { state: q.data, refetch: q.refetch };
}

/**
 * Stop-loss and take-profit for a Morpho position: when the market oracle reaches the borrower's stop or take price,
 * Amphora's keeper closes the whole position in one transaction and returns what is left in the loan token.
 */
export default function StopOrder({ pos: p, onClose }: { pos: MorphoPosition; onClose: () => void }) {
  const { address } = useAccount();
  const tx = useSteps(undefined, "borrow");
  const { state, refetch } = useStop(p);
  const px = p.market.collateral.priceUsd;
  const [stop, setStop] = useState(() => (Math.max(p.liqPrice ?? 0, px * 0.8) * 1.05).toPrecision(4));
  const [take, setTake] = useState("");
  const [slip, setSlip] = useState(1);
  const s = Number(stop) || 0, t = Number(take) || 0;
  const on = !!state?.active;
  const valid = (s > 0 || t > 0) && (s === 0 || s < px) && (t === 0 || t > px) && (s === 0 || !p.liqPrice || s > p.liqPrice);
  const value = (n: number) => p.collateral * n - p.debtUsd;

  async function save() {
    if (!state) return;
    const plan = [...(state.auth ? [] : [{ key: "auth", label: "Allow Amphora Stops on your Morpho position" }]), { key: "set", label: `${s ? `Stop at ${usd(s)}` : ""}${s && t ? " · " : ""}${t ? `take profit at ${usd(t)}` : ""}` }];
    const ok = await tx.run(plan, async ({ send }) => {
      if (!state.auth) await send("auth", { address: MORPHO, abi: morphoAbi, functionName: "setAuthorization", args: [STOPS as `0x${string}`, true] });
      const conv = (n: number) => (n ? BigInt(Math.floor(n * state.perUsd)) : 0n);
      await send("set", { address: STOPS as `0x${string}`, abi: stopsAbi, functionName: "setOrder", args: [toParams(p.market.params), conv(s), conv(t), Math.round(slip * 100)] });
    }, () => p.debtUsd, { batch: true });
    if (ok) { await fetch("/api/stops", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ user: address, market: p.market.id }) }).catch(() => null); refetch(); }
  }
  async function off() {
    const ok = await tx.run([{ key: "cancel", label: "Cancel the order" }], async ({ send }) => {
      await send("cancel", { address: STOPS as `0x${string}`, abi: stopsAbi, functionName: "cancel", args: [p.market.id as Hex] });
    }, () => p.debtUsd);
    if (ok) refetch();
  }
  const inp: React.CSSProperties = { padding: "10px 12px", borderRadius: 10, border: "1px solid var(--line)", background: "var(--surface)", color: "var(--ink)", fontSize: 16, width: "100%" };
  return (
    <Sheet title="Stop-loss and take-profit" onClose={onClose} locked={tx.running}>
      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <p style={{ margin: 0, fontSize: 14, lineHeight: 1.6, color: "var(--ink-2)" }}>When {p.market.collateral.symbol} reaches your price on the market&apos;s oracle, Amphora sells all {p.collateral.toLocaleString(undefined, { maximumFractionDigits: 4 })} {p.market.collateral.symbol}, repays the {p.debt.toLocaleString(undefined, { maximumFractionDigits: 2 })} {p.market.loan.symbol} loan and sends you the rest in {p.market.loan.symbol}. One transaction; the contract checks the price and your slippage.</p>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 8 }}>
          {[["Price now", usd(px)], ["Liquidation at", p.liqPrice ? usd(p.liqPrice) : "—"], ["Order", on ? `${state!.stopUsd ? `stop ${usd(state!.stopUsd)}` : ""}${state!.stopUsd && state!.takeUsd ? " · " : ""}${state!.takeUsd ? `take ${usd(state!.takeUsd)}` : ""}` : "none"]].map(([k, v]) => <div key={k} style={{ background: "var(--surface-2)", borderRadius: 12, padding: "8px 10px" }}><div style={{ fontSize: 11, color: "var(--muted)" }}>{k}</div><div className="num" style={{ fontSize: 14, fontWeight: 600 }}>{v}</div></div>)}
        </div>
        <label style={{ fontSize: 12, color: "var(--muted)", display: "flex", flexDirection: "column", gap: 4 }}>Stop-loss: close if {p.market.collateral.symbol} falls to (USD, empty for none)<input style={inp} inputMode="decimal" value={stop} onChange={(e) => setStop(e.target.value.replace(/[^0-9.]/g, ""))} /></label>
        {s > 0 && <div style={{ fontSize: 13, color: "var(--muted)" }}>You would get back about {usd(Math.max(0, value(s)))} in {p.market.loan.symbol}{p.liqPrice && s <= p.liqPrice ? " (below your liquidation price: set it higher)" : ""}.</div>}
        <label style={{ fontSize: 12, color: "var(--muted)", display: "flex", flexDirection: "column", gap: 4 }}>Take-profit: close if {p.market.collateral.symbol} rises to (USD, empty for none)<input style={inp} inputMode="decimal" value={take} onChange={(e) => setTake(e.target.value.replace(/[^0-9.]/g, ""))} /></label>
        {t > 0 && <div style={{ fontSize: 13, color: "var(--muted)" }}>You would get back about {usd(value(t))} in {p.market.loan.symbol}.</div>}
        <label style={{ fontSize: 12, color: "var(--muted)", display: "flex", flexDirection: "column", gap: 4 }}>Worst sale price accepted vs oracle
          <span style={{ display: "flex", gap: 8, alignItems: "center" }}><input type="range" min={0.5} max={5} step={0.5} value={slip} onChange={(e) => setSlip(Number(e.target.value))} style={{ flex: 1 }} /><b className="num" style={{ color: "var(--ink)", minWidth: 50, textAlign: "right" }}>{slip}%</b></span></label>
        <Notice tone="warn">Checked every 5 minutes on the market&apos;s own oracle, which can lag the market; a fast move can pass your stop before it runs, and in thin markets the sale may not fit your slippage. Keep liquidation alerts on. No fee.</Notice>
        <StepList steps={tx.steps} />
        {tx.error && <Notice tone="error">{tx.error}</Notice>}
        <button onClick={save} disabled={!state || !valid || tx.running} className="btn btn-dark" style={{ minHeight: 50 }}>{tx.running ? "Confirm in your wallet…" : !state ? "Checking…" : on ? "Update order" : "Place order"}</button>
        {on && <button onClick={off} disabled={tx.running} className="btn btn-ghost" style={{ minHeight: 46 }}>Cancel order</button>}
      </div>
    </Sheet>
  );
}

export function StopOrderButton({ pos, onOpen }: { pos: MorphoPosition; onOpen: () => void }) {
  const { state } = useStop(pos);
  if (!STOPS) return null;
  return (
    <button onClick={onOpen} style={{ border: 0, background: "transparent", color: "var(--aqua-deep)", fontWeight: 600, fontSize: 13, cursor: "pointer", minHeight: 36, padding: 0, display: "inline-flex", alignItems: "center", gap: 6 }}>
      <span aria-hidden style={{ width: 8, height: 8, borderRadius: 99, background: state?.active ? "var(--aqua)" : "var(--line-2)" }} />Stop / take profit {state ? (state.active ? "set" : "off") : ""}
    </button>
  );
}
