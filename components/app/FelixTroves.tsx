"use client";
import dynamic from "next/dynamic";
const FelixManage = dynamic(() => import("./FelixManage"), { ssr: false });
const FelixAutoRate = dynamic(() => import("./FelixAutoRate"), { ssr: false });
const FelixGuard = dynamic(() => import("./FelixGuard"), { ssr: false });
import { FELIX_GUARD } from "@/lib/felix";
const RedemptionLine = dynamic(() => import("./FelixAutoRate").then((m) => m.RedemptionLine), { ssr: false });
import { useState } from "react";
import type { FelixTrove } from "@/lib/felix";
import { pct, usd } from "@/lib/format";
import { Logo } from "../Logo";
import { Icon } from "../Icon";

const levelOf = (hf: number) => (hf < 1.1 ? ["At risk", "var(--err-bg)", "var(--err-fg)", "#E0704F"] : hf < 1.4 ? ["Careful", "var(--warn-bg)", "var(--warn-fg)", "#F2B544"] : ["Safe", "var(--ok-bg)", "var(--ok-fg)", "#22B39A"]);

/** Felix troves: fixed-rate feUSD loans with their own liquidation price. */
export default function FelixTroves({ troves, onChange, rescueId }: { troves: FelixTrove[]; onChange?: () => void; rescueId?: string | null }) {
  const [auto, setAuto] = useState<string | null>(null);
  const [guardId, setGuardId] = useState<string | null>(null);
  const [open, setOpen] = useState<{ id: string; mode: "repay" | "borrow" | "add" | "withdraw" | "rate" | "close" } | null>(rescueId && troves.some((t) => t.id === rescueId) ? { id: rescueId, mode: "repay" } : null);
  const sel = troves.find((t) => t.id === open?.id);
  return (
    <>
      {troves.map((t) => {
        const [lv, bg, fg, bar] = levelOf(t.healthFactor);
        const fall = Math.max(0, 1 - t.liquidationPrice / t.price);
        return (
          <div key={t.id} className="card rise" style={{ display: "flex", flexDirection: "column", gap: 12, boxShadow: lv === "At risk" ? `inset 0 0 0 2px ${bar}` : undefined }}>
            <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
              <Logo name="Felix" size={36} />
              <div style={{ flexGrow: 1 }}>
                <div style={{ fontSize: 16, fontWeight: 600 }}>Felix · {t.branch} trove</div>
                <div style={{ fontSize: 12, color: "var(--muted)" }}>Your rate {pct(t.rate, 1)} · health factor</div>
              </div>
              <div style={{ textAlign: "right" }}>
                <div className="num" style={{ fontSize: 22, fontWeight: 600 }}>{Number.isFinite(t.healthFactor) ? t.healthFactor.toFixed(2) : "∞"}</div>
                <span className="pill" style={{ background: bg, color: fg }}>{lv}</span>
              </div>
            </div>
            <div>
              <div className="bar-track" style={{ height: 8 }}><div style={{ height: 8, borderRadius: 4, width: `${Math.min(100, (1 / t.healthFactor) * 100)}%`, background: bar }} /></div>
              <div style={{ display: "flex", justifyContent: "space-between", marginTop: 6, fontSize: 12, color: "var(--muted)" }}>
                <span>Liquidation at {usd(t.liquidationPrice)}</span><span>{t.branch} can fall ~{Math.round(fall * 100)}%</span>
              </div>
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 8 }}>
              {[["Collateral", `${t.coll.toLocaleString(undefined, { maximumFractionDigits: 2 })} ${t.branch}`], ["Debt", `${usd(t.debt, true).replace("$", "")} feUSD`], ["Value", usd(t.collUsd, true)]].map(([l, v]) => (
                <div key={l} style={{ background: "var(--surface-2)", borderRadius: 12, padding: "8px 10px" }}><div style={{ fontSize: 11, color: "var(--muted)" }}>{l}</div><div className="num" style={{ fontSize: 13, fontWeight: 600 }}>{v}</div></div>
              ))}
            </div>
            <RedemptionLine trove={t} onOpen={() => setAuto(t.id)} />
            {FELIX_GUARD && (t.branch === "HYPE" || t.branch === "kHYPE") && <button onClick={() => setGuardId(t.id)} style={{ border: 0, background: "transparent", color: "var(--aqua-deep)", fontWeight: 600, fontSize: 13, cursor: "pointer", minHeight: 36, padding: 0, display: "inline-flex", alignItems: "center", gap: 6, alignSelf: "flex-start" }}><Icon name="lock" size={14} />Auto-protect and stops</button>}
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr 44px", gap: 6 }}>
              <button onClick={() => setOpen({ id: t.id, mode: "repay" })} className="btn btn-dark" style={{ minHeight: 44, fontSize: 13, padding: 0 }}>Repay</button>
              <button onClick={() => setOpen({ id: t.id, mode: "add" })} className="btn btn-ghost" style={{ minHeight: 44, fontSize: 13, padding: 0 }}>Add</button>
              <button onClick={() => setOpen({ id: t.id, mode: "rate" })} className="btn btn-ghost" style={{ minHeight: 44, fontSize: 13, padding: 0 }}>More</button>
              <a href="https://www.usefelix.xyz" target="_blank" rel="noopener noreferrer" aria-label="Open Felix" className="btn btn-ghost" style={{ minHeight: 44, width: 44, padding: 0 }}><Icon name="ext" size={14} /></a>
            </div>
          </div>
        );
      })}
      {guardId && troves.find((x) => x.id === guardId) && <FelixGuard trove={troves.find((x) => x.id === guardId)!} onClose={() => { setGuardId(null); onChange?.(); }} />}
      {auto && troves.find((x) => x.id === auto) && <FelixAutoRate trove={troves.find((x) => x.id === auto)!} onClose={() => { setAuto(null); onChange?.(); }} />}
      {sel && open && <FelixManage trove={sel} initial={open.mode} onClose={() => setOpen(null)} onDone={() => onChange?.()} />}
    </>
  );
}
