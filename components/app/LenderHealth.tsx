"use client";
import dynamic from "next/dynamic";
const ManageLoan = dynamic(() => import("./ManageLoan"), { ssr: false });
const CollateralSwap = dynamic(() => import("./CollateralSwap"), { ssr: false });
const RepayWithCollateral = dynamic(() => import("./RepayWithCollateral"), { ssr: false });
const AaveGuard = dynamic(() => import("./AaveGuard"), { ssr: false });
const AaveMove = dynamic(() => import("./AaveMove"), { ssr: false });
const MoveToFelix = dynamic(() => import("./MoveToFelix"), { ssr: false });
const CrossRefi = dynamic(() => import("./CrossRefi"), { ssr: false });
const TransferLoan = dynamic(() => import("./TransferLoan"), { ssr: false });
import ManageMenu from "./ManageMenu";
import { AUTO_REFI } from "@/lib/morpho";
import { felixBranchFor } from "./MoveToFelix";
import { AAVE_GUARD } from "@/lib/aave";
import { MIGRATOR } from "@/lib/morpho";
import { aaveAdapter } from "./RepayWithCollateral";
import { useEffect, useRef, useState } from "react";
import { COLLATERAL_TOKENS, type LenderPosition } from "@/lib/aave";
import { usd } from "@/lib/format";
import { Logo } from "../Logo";
import { Icon } from "../Icon";
import { RefiBanner, RefiSheet, useRefiOffer } from "./Refinance";

const SWAPPABLE = new Set(Object.values(COLLATERAL_TOKENS).map((t) => t.address.toLowerCase()));
type Level = "Safe" | "Careful" | "At risk" | "No debt";
const tone: Record<Level, { bg: string; fg: string; bar: string }> = {
  Safe: { bg: "var(--ok-bg)", fg: "var(--ok-fg)", bar: "#22B39A" },
  Careful: { bg: "var(--warn-bg)", fg: "var(--warn-fg)", bar: "#F2B544" },
  "At risk": { bg: "var(--err-bg)", fg: "var(--err-fg)", bar: "#E0704F" },
  "No debt": { bg: "var(--surface-2)", fg: "#4A5A72", bar: "#B8C4C1" }
};
const levelOf = (hf: number | null): Level => (hf == null ? "No debt" : hf < 1.15 ? "At risk" : hf < 1.5 ? "Careful" : "Safe");
const fmtAmt = (n: number) => (n >= 1000 ? n.toLocaleString(undefined, { maximumFractionDigits: 0 }) : n >= 1 ? n.toLocaleString(undefined, { maximumFractionDigits: 2 }) : n.toPrecision(3));

/** Lending positions across every lender, with health factor and room before liquidation. */
export default function LenderHealth({ positions, loading, mids = {}, onChange, hideEmpty, rescueId }: { positions?: LenderPosition[]; loading?: boolean; mids?: Record<string, number>; onChange?: () => void; hideEmpty?: boolean; rescueId?: string | null }) {
  const [notify, setNotify] = useState(false);
  const [manage, setManage] = useState<{ id: string; mode: "repay" | "add" | "withdraw" } | null>(null);
  const [swapId, setSwapId] = useState<string | null>(null);
  const [rwcId, setRwcId] = useState<string | null>(null);
  const [guardId, setGuardId] = useState<string | null>(null);
  const [moveId, setMoveId] = useState<string | null>(null);
  const [felixId, setFelixId] = useState<string | null>(null);
  const [refiId, setRefiId] = useState<string | null>(null);
  const [tlId, setTlId] = useState<string | null>(null);
  const alerted = useRef<Set<string>>(new Set());
  const rescued = useRef(false);
  useEffect(() => {
    if (rescued.current || !rescueId || !positions?.some((p) => p.id === rescueId)) return;
    rescued.current = true; setManage({ id: rescueId, mode: "repay" });
  }, [rescueId, positions]);
  const [hasNotify, setHasNotify] = useState(false);
  useEffect(() => setHasNotify("Notification" in window), []);
  useEffect(() => {
    if (!notify || !positions || typeof Notification === "undefined" || Notification.permission !== "granted") return;
    for (const p of positions) {
      if (levelOf(p.healthFactor) === "At risk" && !alerted.current.has(p.id)) {
        alerted.current.add(p.id);
        new Notification(`Amphora: ${p.name} loan near liquidation`, { body: `Health factor ${p.healthFactor?.toFixed(2)}. Repay or add collateral.`, icon: "/icon.svg" });
      }
      if (levelOf(p.healthFactor) !== "At risk") alerted.current.delete(p.id);
    }
  }, [positions, notify]);

  if (loading) return <div className="shim" style={{ height: 120, borderRadius: 18 }} />;
  if (!positions?.length) {
    if (hideEmpty) return null;
    return <div className="card" style={{ fontSize: 14, color: "var(--ink-2)" }}>No loans on HyperLend, HypurrFi or Felix. <a href="/app/borrow" style={{ color: "var(--aqua-deep)", fontWeight: 600 }}>Find the cheapest route</a>.</div>;
  }
  const canNotify = hasNotify && positions.some((p) => p.healthFactor != null);
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      {canNotify && (
        <button onClick={async () => setNotify((await Notification.requestPermission()) === "granted")} className={notify ? "btn btn-ghost" : "btn btn-dark"} style={{ alignSelf: "flex-start", minHeight: 44, padding: "0 16px", fontSize: 14 }}>
          {notify ? "Loan alerts on" : "Alert me before liquidation"}
        </button>
      )}
      {positions.map((p) => {
        const lv = levelOf(p.healthFactor);
        const limit = p.collateralUsd * p.liqThreshold;
        const used = limit > 0 ? Math.min(1, p.debtUsd / limit) : 0;
        const room = p.healthFactor ? Math.max(0, 1 - 1 / p.healthFactor) : null;
        return (
          <div key={p.id} className="card rise" style={{ display: "flex", flexDirection: "column", gap: 12, boxShadow: lv === "At risk" ? `inset 0 0 0 2px ${tone[lv].bar}` : undefined }}>
            <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
              <Logo name={p.name} size={36} />
              <div style={{ flexGrow: 1 }}>
                <div style={{ fontSize: 16, fontWeight: 600 }}>{p.name}</div>
                <div style={{ fontSize: 12, color: "var(--muted)" }}>HyperEVM · health factor</div>
              </div>
              <div style={{ textAlign: "right" }}>
                <div className="num" style={{ fontSize: 22, fontWeight: 600 }}>{p.healthFactor == null ? "∞" : p.healthFactor > 99 ? ">99" : p.healthFactor.toFixed(2)}</div>
                <span className="pill" style={{ background: tone[lv].bg, color: tone[lv].fg }}>{lv}</span>
              </div>
            </div>
            <div>
              <div className="bar-track" style={{ height: 8 }} aria-label={`Debt is ${Math.round(used * 100)}% of the liquidation limit`}><div style={{ height: 8, borderRadius: 4, width: `${used * 100}%`, background: tone[lv].bar, transition: "width .6s" }} /></div>
              <div style={{ display: "flex", justifyContent: "space-between", marginTop: 6, fontSize: 12, color: "var(--muted)" }}>
                <span>Debt {Math.round(used * 100)}% of liquidation limit</span>
                {room != null && <span>Collateral can fall ~{Math.round(room * 100)}%</span>}
              </div>
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 8 }}>
              {[["Collateral", p.collateralUsd], ["Debt", p.debtUsd], ["Can borrow", p.availableUsd]].map(([l, v]) => (
                <div key={l as string} style={{ background: "var(--surface-2)", borderRadius: 12, padding: "8px 10px" }}><div style={{ fontSize: 11, color: "var(--muted)" }}>{l}</div><div className="num" style={{ fontSize: 14, fontWeight: 600 }}>{usd(v as number, true)}</div></div>
              ))}
            </div>
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap", fontSize: 12 }}>
              {p.supplied.map((s) => <span key={"s" + s.symbol} className="num" style={{ padding: "4px 9px", borderRadius: 99, background: "var(--ok-bg)", color: "var(--ok-fg)" }}>+{fmtAmt(s.amount)} {s.symbol}</span>)}
              {p.borrowed.map((b) => <span key={"b" + b.symbol} className="num" style={{ padding: "4px 9px", borderRadius: 99, background: "var(--err-bg)", color: "var(--err-fg)" }}>−{fmtAmt(b.amount)} {b.symbol}</span>)}
            </div>
            <Refi position={p} mids={mids} onChange={onChange} />
            {p.borrowed.length > 0 && p.supplied.some((s) => s.collateral && SWAPPABLE.has(s.address.toLowerCase())) && (
              <ManageMenu groups={[
                { title: "Protect", hint: "Act before liquidation", items: [AAVE_GUARD && (p.id === "hyperlend" || p.id === "hypurrfi") && <button key="gd" onClick={() => setGuardId(p.id)} style={{ border: 0, background: "transparent", color: "var(--aqua-deep)", fontWeight: 600, fontSize: 13, cursor: "pointer", minHeight: 36, padding: 0, display: "inline-flex", alignItems: "center", gap: 6 }}><Icon name="lock" size={14} />Auto-protect and stops</button>] },
                { title: "Move", hint: "Same loan, better place", items: [<button key="sw" onClick={() => setSwapId(p.id)} style={{ border: 0, background: "transparent", color: "var(--aqua-deep)", fontWeight: 600, fontSize: 13, cursor: "pointer", minHeight: 36, padding: 0, display: "inline-flex", alignItems: "center", gap: 6 }}><Icon name="swap" size={14} />Swap collateral, keep the loan</button>, MIGRATOR && (p.id === "hyperlend" || p.id === "hypurrfi") && <button key="mv" onClick={() => setMoveId(p.id)} style={{ border: 0, background: "transparent", color: "var(--aqua-deep)", fontWeight: 600, fontSize: 13, cursor: "pointer", minHeight: 36, padding: 0, display: "inline-flex", alignItems: "center", gap: 6 }}><Icon name="swap" size={14} />Move to Morpho or swap debt</button>, MIGRATOR && (p.id === "hyperlend" || p.id === "hypurrfi") && p.supplied.some((s) => s.collateral && felixBranchFor(s.address)) && <button key="fx" onClick={() => setFelixId(p.id)} style={{ border: 0, background: "transparent", color: "var(--aqua-deep)", fontWeight: 600, fontSize: 13, cursor: "pointer", minHeight: 36, padding: 0, display: "inline-flex", alignItems: "center", gap: 6 }}><Icon name="swap" size={14} />Move into Felix</button>, MIGRATOR && (p.id === "hyperlend" || p.id === "hypurrfi") && p.borrowed.length === 1 && <button key="tl" onClick={() => setTlId(p.id)} style={{ border: 0, background: "transparent", color: "var(--aqua-deep)", fontWeight: 600, fontSize: 13, cursor: "pointer", minHeight: 36, padding: 0, display: "inline-flex", alignItems: "center", gap: 6 }}><Icon name="arrow" size={14} />Move to another wallet</button>] },
                { title: "Automate", hint: "Cheaper rate, hands-free", items: [AUTO_REFI && (p.id === "hyperlend" || p.id === "hypurrfi") && p.borrowed.length === 1 && <button key="rf" onClick={() => setRefiId(p.id)} style={{ border: 0, background: "transparent", color: "var(--aqua-deep)", fontWeight: 600, fontSize: 13, cursor: "pointer", minHeight: 36, padding: 0, display: "inline-flex", alignItems: "center", gap: 6 }}><Icon name="refresh" size={14} />Auto-refinance across lenders</button>] },
                { title: "Close", hint: "Repay with the collateral", items: [<button key="rwc" onClick={() => setRwcId(p.id)} style={{ border: 0, background: "transparent", color: "var(--aqua-deep)", fontWeight: 600, fontSize: 13, cursor: "pointer", minHeight: 36, padding: 0, display: "inline-flex", alignItems: "center", gap: 6 }}><Icon name="borrow" size={14} />Repay with collateral</button>] }
              ]} />
            )}
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr 44px", gap: 6 }}>
              {p.borrowed.length > 0 && <button onClick={() => setManage({ id: p.id, mode: "repay" })} className="btn btn-dark" style={{ minHeight: 44, fontSize: 13, padding: 0 }}>Repay</button>}
              <button onClick={() => setManage({ id: p.id, mode: "add" })} className="btn btn-ghost" style={{ minHeight: 44, fontSize: 13, padding: 0, gridColumn: p.borrowed.length ? undefined : "span 2" }}>Add</button>
              <button onClick={() => setManage({ id: p.id, mode: "withdraw" })} className="btn btn-ghost" style={{ minHeight: 44, fontSize: 13, padding: 0 }}>Withdraw</button>
              <a href={p.url} target="_blank" rel="noopener noreferrer" aria-label={`Open ${p.name}`} className="btn btn-ghost" style={{ minHeight: 44, width: 44, padding: 0 }}><Icon name="ext" size={14} /></a>
            </div>
          </div>
        );
      })}
      {tlId && (() => { const pos = positions.find((x) => x.id === tlId); return pos ? <TransferLoan src={{ kind: "aave", pos }} onClose={() => setTlId(null)} onDone={() => onChange?.()} /> : null; })()}
      {refiId && (() => { const pos = positions.find((x) => x.id === refiId); const c = pos && [...pos.supplied].filter((x) => x.collateral).sort((a, b) => b.amount - a.amount)[0]; const d = pos?.borrowed[0]; return pos && c && d ? <CrossRefi coll={{ address: c.address, symbol: c.symbol }} debt={{ address: d.address, symbol: d.symbol }} debtAmount={d.amount} debtDecimals={d.decimals} label={`now on ${pos.name}`} onClose={() => setRefiId(null)} /> : null; })()}
      {felixId && (() => { const pos = positions.find((x) => x.id === felixId); return pos ? <MoveToFelix src={{ kind: "aave", pos }} onClose={() => setFelixId(null)} onDone={() => onChange?.()} /> : null; })()}
      {moveId && (() => { const pos = positions.find((x) => x.id === moveId); return pos ? <AaveMove pos={pos} onClose={() => setMoveId(null)} onDone={() => onChange?.()} /> : null; })()}
      {guardId && (() => { const pos = positions.find((x) => x.id === guardId); return pos ? <AaveGuard pos={pos} onClose={() => { setGuardId(null); onChange?.(); }} /> : null; })()}
      {rwcId && (() => { const pos = positions.find((x) => x.id === rwcId); return pos ? <RepayWithCollateral adapter={aaveAdapter(pos, mids ?? {})} onClose={() => setRwcId(null)} onDone={() => onChange?.()} /> : null; })()}
      {swapId && (() => { const pos = positions.find((x) => x.id === swapId); return pos ? <CollateralSwap position={pos} mids={mids} onClose={() => setSwapId(null)} onDone={() => onChange?.()} /> : null; })()}
      {manage && (() => { const pos = positions.find((x) => x.id === manage.id); return pos ? <ManageLoan position={pos} mids={mids} initial={manage.mode} onClose={() => setManage(null)} onDone={() => onChange?.()} /> : null; })()}
    </div>
  );
}

function Refi({ position, mids, onChange }: { position: LenderPosition; mids: Record<string, number>; onChange?: () => void }) {
  const offer = useRefiOffer(position, mids);
  const [open, setOpen] = useState(false);
  if (!offer) return null;
  return (
    <>
      <RefiBanner offer={offer} onOpen={() => setOpen(true)} />
      {open && <RefiSheet position={position} offer={offer} onClose={() => setOpen(false)} onDone={() => onChange?.()} />}
    </>
  );
}
