"use client";
import dynamic from "next/dynamic";
import { useState } from "react";
import type { MorphoPosition } from "@/lib/morpho";
import { pct, usd } from "@/lib/format";
import { Logo } from "../Logo";
import { Icon } from "../Icon";
const MorphoManage = dynamic(() => import("./MorphoManage"), { ssr: false });
const RepayWithCollateral = dynamic(() => import("./RepayWithCollateral"), { ssr: false });
import { morphoAdapter } from "./RepayWithCollateral";
import { AUTO_REFI, MIGRATOR, MORPHO_SWAP } from "@/lib/morpho";
const MorphoCollateralSwap = dynamic(() => import("./MorphoCollateralSwap"), { ssr: false });
const MorphoDebtSwap = dynamic(() => import("./MorphoDebtSwap"), { ssr: false });
const MoveToFelix = dynamic(() => import("./MoveToFelix"), { ssr: false });
const CrossRefi = dynamic(() => import("./CrossRefi"), { ssr: false });
const TransferLoan = dynamic(() => import("./TransferLoan"), { ssr: false });
import ManageMenu from "./ManageMenu";
import { felixBranchFor } from "./MoveToFelix";
const MorphoSoftLiq = dynamic(() => import("./MorphoSoftLiq"), { ssr: false });
const SoftLiqButton = dynamic(() => import("./MorphoSoftLiq").then((m) => m.SoftLiqButton), { ssr: false });
const AutoProtect = dynamic(() => import("./AutoProtect"), { ssr: false });
const AutoProtectButton = dynamic(() => import("./AutoProtect").then((m) => m.AutoProtectButton), { ssr: false });
const AutoRefinance = dynamic(() => import("./AutoRefinance"), { ssr: false });
const AutoRefinanceButton = dynamic(() => import("./AutoRefinance").then((m) => m.AutoRefinanceButton), { ssr: false });
const StopOrder = dynamic(() => import("./StopOrder"), { ssr: false });
const StopOrderButton = dynamic(() => import("./StopOrder").then((m) => m.StopOrderButton), { ssr: false });
const MorphoClose = dynamic(() => import("./MorphoLeverage").then((m) => m.MorphoClose), { ssr: false });

const levelOf = (hf: number) => (hf < 1.1 ? ["At risk", "var(--err-bg)", "var(--err-fg)", "#E0704F"] : hf < 1.4 ? ["Careful", "var(--warn-bg)", "var(--warn-fg)", "#F2B544"] : ["Safe", "var(--ok-bg)", "var(--ok-fg)", "#22B39A"]);

/** Open Morpho Blue borrows: health, liquidation price and wallet actions. */
export default function MorphoLoans({ loans, onChange, rescueId }: { loans: MorphoPosition[]; onChange?: () => void; rescueId?: string | null }) {
  const [open, setOpen] = useState<{ id: string; mode: "repay" | "add" | "withdraw" | "rescue" } | null>(rescueId ? { id: rescueId, mode: "rescue" } : null);
  const sel = loans.find((l) => l.market.id === open?.id);
  const [rwc, setRwc] = useState<MorphoPosition | null>(null);
  const [mcs, setMcs] = useState<MorphoPosition | null>(null);
  const [mds, setMds] = useState<MorphoPosition | null>(null);
  const [mtf, setMtf] = useState<MorphoPosition | null>(null);
  const [xr, setXr] = useState<MorphoPosition | null>(null);
  const [tl, setTl] = useState<MorphoPosition | null>(null);
  const [cls, setCls] = useState<MorphoPosition | null>(null);
  const [soft, setSoft] = useState<MorphoPosition | null>(null);
  const [prot, setProt] = useState<MorphoPosition | null>(null);
  const [refi, setRefi] = useState<MorphoPosition | null>(null);
  const [stop, setStop] = useState<MorphoPosition | null>(null);
  return (
    <>
      {loans.map((l) => {
        const hf = l.healthFactor ?? Infinity;
        const [lv, bg, fg, bar] = levelOf(hf);
        return (
          <div key={l.market.id} className="card rise" style={{ display: "flex", flexDirection: "column", gap: 12, boxShadow: lv === "At risk" ? `inset 0 0 0 2px ${bar}` : undefined }}>
            <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
              <Logo name="Morpho" size={36} />
              <div style={{ flexGrow: 1 }}>
                <div style={{ fontSize: 16, fontWeight: 600 }}>Morpho · {l.market.collateral.symbol}/{l.market.loan.symbol}</div>
                <div style={{ fontSize: 12, color: "var(--muted)" }}>{pct(l.market.borrowApy / 100, 2)} APY · liquidation at {pct(l.market.lltv, 0)} LTV</div>
              </div>
              <div style={{ textAlign: "right" }}>
                <div className="num" style={{ fontSize: 22, fontWeight: 600 }}>{Number.isFinite(hf) ? hf.toFixed(2) : "∞"}</div>
                <span className="pill" style={{ background: bg, color: fg }}>{lv}</span>
              </div>
            </div>
            {l.debt > 0 && (
              <div>
                <div className="bar-track" style={{ height: 8 }}><div style={{ height: 8, borderRadius: 4, width: `${Math.min(100, (1 / hf) * 100)}%`, background: bar }} /></div>
                {l.liqPrice && <div style={{ display: "flex", justifyContent: "space-between", marginTop: 6, fontSize: 12, color: "var(--muted)" }}>
                  <span>Liquidation at {usd(l.liqPrice)}</span><span>{l.market.collateral.symbol} can fall ~{Math.max(0, Math.round((1 - l.liqPrice / Math.max(1e-9, l.market.collateral.priceUsd)) * 100))}%</span>
                </div>}
              </div>
            )}
            <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 8 }}>
              {[["Collateral", `${l.collateral.toLocaleString(undefined, { maximumFractionDigits: 4 })} ${l.market.collateral.symbol}`], ["Debt", `${l.debt.toLocaleString(undefined, { maximumFractionDigits: 2 })} ${l.market.loan.symbol}`], ["Value", usd(l.collateralUsd, true)]].map(([k, v]) => (
                <div key={k} style={{ background: "var(--surface-2)", borderRadius: 12, padding: "8px 10px" }}><div style={{ fontSize: 11, color: "var(--muted)" }}>{k}</div><div className="num" style={{ fontSize: 13, fontWeight: 600 }}>{v}</div></div>
              ))}
            </div>
            {l.debt > 0 && (
              <ManageMenu groups={[
                { title: "Protect", hint: "Act before liquidation", items: [<SoftLiqButton key="soft" pos={l} onOpen={() => setSoft(l)} />, <AutoProtectButton key="prot" pos={l} onOpen={() => setProt(l)} />, <StopOrderButton key="stop" pos={l} onOpen={() => setStop(l)} />] },
                { title: "Move", hint: "Same loan, better place", items: [MORPHO_SWAP && <button key="mcs" onClick={() => setMcs(l)} style={{ border: 0, background: "transparent", color: "var(--aqua-deep)", fontWeight: 600, fontSize: 13, cursor: "pointer", minHeight: 36, padding: 0, display: "inline-flex", alignItems: "center", gap: 6 }}><Icon name="swap" size={14} />Swap collateral in one go</button>, MIGRATOR && <button key="mds" onClick={() => setMds(l)} style={{ border: 0, background: "transparent", color: "var(--aqua-deep)", fontWeight: 600, fontSize: 13, cursor: "pointer", minHeight: 36, padding: 0, display: "inline-flex", alignItems: "center", gap: 6 }}><Icon name="swap" size={14} />Swap debt token</button>, MIGRATOR && felixBranchFor(l.market.collateral.address) && <button key="mtf" onClick={() => setMtf(l)} style={{ border: 0, background: "transparent", color: "var(--aqua-deep)", fontWeight: 600, fontSize: 13, cursor: "pointer", minHeight: 36, padding: 0, display: "inline-flex", alignItems: "center", gap: 6 }}><Icon name="swap" size={14} />Move into Felix</button>, MIGRATOR && <button key="tl" onClick={() => setTl(l)} style={{ border: 0, background: "transparent", color: "var(--aqua-deep)", fontWeight: 600, fontSize: 13, cursor: "pointer", minHeight: 36, padding: 0, display: "inline-flex", alignItems: "center", gap: 6 }}><Icon name="arrow" size={14} />Move to another wallet</button>] },
                { title: "Automate", hint: "Cheaper rate, hands-free", items: [<AutoRefinanceButton key="refi" onOpen={() => setRefi(l)} />, AUTO_REFI && <button key="xr" onClick={() => setXr(l)} style={{ border: 0, background: "transparent", color: "var(--aqua-deep)", fontWeight: 600, fontSize: 13, cursor: "pointer", minHeight: 36, padding: 0, display: "inline-flex", alignItems: "center", gap: 6 }}><Icon name="refresh" size={14} />Auto-refinance across lenders</button>] },
                { title: "Close", hint: "Repay with the collateral", items: [<button key="rwc" onClick={() => setRwc(l)} style={{ border: 0, background: "transparent", color: "var(--aqua-deep)", fontWeight: 600, fontSize: 13, cursor: "pointer", minHeight: 36, padding: 0, display: "inline-flex", alignItems: "center", gap: 6 }}><Icon name="borrow" size={14} />Repay with collateral</button>, MORPHO_SWAP && <button key="cls" onClick={() => setCls(l)} style={{ border: 0, background: "transparent", color: "var(--aqua-deep)", fontWeight: 600, fontSize: 13, cursor: "pointer", minHeight: 36, padding: 0, display: "inline-flex", alignItems: "center", gap: 6 }}><Icon name="lock" size={14} />Close in one go</button>] }
              ]} />
            )}
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr 44px", gap: 6 }}>
              <button onClick={() => setOpen({ id: l.market.id, mode: "repay" })} className="btn btn-dark" style={{ minHeight: 44, fontSize: 13, padding: 0 }}>Repay</button>
              <button onClick={() => setOpen({ id: l.market.id, mode: "add" })} className="btn btn-ghost" style={{ minHeight: 44, fontSize: 13, padding: 0 }}>Add</button>
              <button onClick={() => setOpen({ id: l.market.id, mode: "withdraw" })} className="btn btn-ghost" style={{ minHeight: 44, fontSize: 13, padding: 0 }}>Withdraw</button>
              <a href={`https://app.morpho.org/hyperevm/market/${l.market.id}`} target="_blank" rel="noopener noreferrer" aria-label="Open on Morpho" className="btn btn-ghost" style={{ minHeight: 44, width: 44, padding: 0 }}><Icon name="ext" size={14} /></a>
            </div>
          </div>
        );
      })}
      {stop && <StopOrder pos={stop} onClose={() => { setStop(null); onChange?.(); }} />}
      {refi && <AutoRefinance pos={refi} onClose={() => { setRefi(null); onChange?.(); }} />}
      {prot && <AutoProtect pos={prot} onClose={() => { setProt(null); onChange?.(); }} />}
      {soft && <MorphoSoftLiq pos={soft} onClose={() => { setSoft(null); onChange?.(); }} />}
      {cls && <MorphoClose pos={cls} onClose={() => setCls(null)} onDone={() => onChange?.()} />}
      {tl && <TransferLoan src={{ kind: "morpho", pos: tl }} onClose={() => setTl(null)} onDone={() => onChange?.()} />}
      {xr && <CrossRefi coll={{ address: xr.market.collateral.address, symbol: xr.market.collateral.symbol }} debt={{ address: xr.market.loan.address, symbol: xr.market.loan.symbol }} debtAmount={xr.debt} debtDecimals={xr.market.loan.decimals} label="now on Morpho" onClose={() => setXr(null)} />}
      {mtf && <MoveToFelix src={{ kind: "morpho", pos: mtf }} onClose={() => setMtf(null)} onDone={() => onChange?.()} />}
      {mds && <MorphoDebtSwap pos={mds} onClose={() => setMds(null)} onDone={() => onChange?.()} />}
      {mcs && <MorphoCollateralSwap pos={mcs} onClose={() => setMcs(null)} onDone={() => onChange?.()} />}
      {rwc && <RepayWithCollateral adapter={morphoAdapter(rwc)} onClose={() => setRwc(null)} onDone={() => onChange?.()} />}
      {sel && open && <MorphoManage pos={sel} initial={open.mode} onClose={() => setOpen(null)} onDone={() => onChange?.()} />}
    </>
  );
}
