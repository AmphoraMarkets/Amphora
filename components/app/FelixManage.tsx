"use client";
import { useEffect, useState } from "react";
import { useAccount, usePublicClient } from "wagmi";
import { formatUnits, parseUnits } from "viem";
import { FELIX, FELIX_MIN_DEBT, FELIX_MIN_RATE, borrowerOpsManageAbi, hintHelpersAbi, type FelixTrove } from "@/lib/felix";
import { erc20Abi } from "@/lib/aave";
import { hyperEvm } from "@/lib/chains";
import { Notice, Sheet, StepList } from "./Sheet";
import { useSteps } from "./useSteps";
import { balanceToken, collSteps, prepareColl, unwrapColl, unwrapSteps } from "./felixColl";

type Mode = "repay" | "borrow" | "add" | "withdraw" | "rate" | "close";
const TABS: [Mode, string][] = [["repay", "Repay"], ["borrow", "Borrow"], ["add", "Add"], ["withdraw", "Withdraw"], ["rate", "Rate"], ["close", "Close"]];

/** Full control of a Felix trove from the wallet: repay, borrow more, move collateral, change rate, close. */
export default function FelixManage({ trove: t, initial = "repay", onClose, onDone }: { trove: FelixTrove; initial?: Mode; onClose: () => void; onDone: () => void }) {
  const b = FELIX.branches[t.branch];
  const id = BigInt(t.id);
  const { address } = useAccount();
  const client = usePublicClient({ chainId: hyperEvm.id });
  const tx = useSteps(undefined, "felix");
  const [mode, setMode] = useState<Mode>(initial);
  const [amount, setAmount] = useState("");
  const [rate, setRate] = useState(Math.round(t.rate * 1000) / 10);
  const [feUsd, setFeUsd] = useState<number | null>(null);
  const [fee, setFee] = useState<number | null>(null);

  useEffect(() => {
    if (!address || !client) return;
    client.readContract({ address: FELIX.feUSD, abi: erc20Abi, functionName: "balanceOf", args: [address] }).then((v) => setFeUsd(Number(formatUnits(v, 18)))).catch(() => {});
  }, [address, client, tx.done]);

  const qty = Number(amount) || 0;
  const wei = parseUnits(qty.toFixed(8), 18);
  useEffect(() => {
    if (!client || (mode !== "borrow" && mode !== "rate")) { setFee(null); return; }
    const call = mode === "borrow"
      ? client.readContract({ address: FELIX.hintHelpers, abi: hintHelpersAbi, functionName: "predictAdjustTroveUpfrontFee", args: [b.collIndex, id, wei] })
      : client.readContract({ address: FELIX.hintHelpers, abi: hintHelpersAbi, functionName: "predictAdjustInterestRateUpfrontFee", args: [b.collIndex, id, parseUnits((rate / 100).toFixed(6), 18)] });
    call.then((f) => setFee(Number(formatUnits(f, 18)))).catch(() => setFee(null));
  }, [mode, qty, rate, client]); // eslint-disable-line react-hooks/exhaustive-deps

  const newDebt = mode === "repay" ? t.debt - qty : mode === "borrow" ? t.debt + qty + (fee ?? 0) : t.debt;
  const newColl = mode === "add" ? t.coll + qty : mode === "withdraw" ? t.coll - qty : t.coll;
  const hfAfter = newDebt > 0 ? (newColl * t.price) / newDebt / t.mcr : Infinity;
  const maxWithdraw = Math.max(0, t.coll - (t.debt * t.mcr * 1.25) / t.price);
  const blocked =
    mode === "rate" ? (rate < FELIX_MIN_RATE * 100 ? "Below Felix's minimum rate" : Math.abs(rate / 100 - t.rate) < 0.0005 ? "Pick a new rate" : null) :
    mode === "close" ? ((feUsd ?? 0) < t.debt ? `You need ${t.debt.toFixed(2)} feUSD in your wallet` : null) :
    qty <= 0 ? "Enter an amount" :
    mode === "repay" && qty > (feUsd ?? 0) ? "Not enough feUSD in your wallet" :
    mode === "repay" && newDebt < FELIX_MIN_DEBT ? `Debt can't go below ${FELIX_MIN_DEBT.toLocaleString()} feUSD. Use Close to repay everything.` :
    mode === "withdraw" && qty > t.coll ? "More than your collateral" :
    (mode === "withdraw" || mode === "borrow") && hfAfter < 1.05 ? "This would put the trove at liquidation" : null;

  async function go() {
    if (!address) return;
    if (mode === "repay") {
      await tx.run([{ key: "go", label: `Repay ${qty.toLocaleString()} feUSD` }], async ({ send }) => {
        await send("go", { address: b.bo, abi: borrowerOpsManageAbi, functionName: "adjustTrove", args: [id, 0n, false, wei, false, 0n] });
      });
    } else if (mode === "borrow") {
      await tx.run([{ key: "go", label: `Borrow ${qty.toLocaleString()} more feUSD` }], async ({ send, client }) => {
        const f = await client.readContract({ address: FELIX.hintHelpers, abi: hintHelpersAbi, functionName: "predictAdjustTroveUpfrontFee", args: [b.collIndex, id, wei] });
        await send("go", { address: b.bo, abi: borrowerOpsManageAbi, functionName: "adjustTrove", args: [id, 0n, false, wei, true, (f * 110n) / 100n + 1n] });
      });
    } else if (mode === "add") {
      await tx.run([...collSteps(t.branch), { key: "go", label: `Add ${qty} ${t.branch}` }], async (ctx) => {
        const coll = await prepareColl(t.branch, qty, address, ctx);
        await ctx.send("go", { address: b.bo, abi: borrowerOpsManageAbi, functionName: "addColl", args: [id, coll] });
      });
    } else if (mode === "withdraw") {
      await tx.run([{ key: "go", label: `Withdraw ${qty} ${t.branch}` }, ...unwrapSteps(t.branch)], async (ctx) => {
        const before = await ctx.client.readContract({ address: balanceToken(t.branch), abi: erc20Abi, functionName: "balanceOf", args: [address] });
        await ctx.send("go", { address: b.bo, abi: borrowerOpsManageAbi, functionName: "withdrawColl", args: [id, wei] });
        await unwrapColl(t.branch, before, address, ctx);
      });
    } else if (mode === "rate") {
      const r = parseUnits((rate / 100).toFixed(6), 18);
      await tx.run([{ key: "go", label: `Change rate to ${rate.toFixed(1)}%` }], async ({ send, client }) => {
        const f = await client.readContract({ address: FELIX.hintHelpers, abi: hintHelpersAbi, functionName: "predictAdjustInterestRateUpfrontFee", args: [b.collIndex, id, r] });
        await send("go", { address: b.bo, abi: borrowerOpsManageAbi, functionName: "adjustTroveInterestRate", args: [id, r, 0n, 0n, (f * 110n) / 100n + 1n] });
      });
    } else {
      await tx.run([{ key: "go", label: "Repay all and close trove" }, ...unwrapSteps(t.branch)], async (ctx) => {
        const before = await ctx.client.readContract({ address: balanceToken(t.branch), abi: erc20Abi, functionName: "balanceOf", args: [address] });
        await ctx.send("go", { address: b.bo, abi: borrowerOpsManageAbi, functionName: "closeTrove", args: [id] });
        await unwrapColl(t.branch, before, address, ctx);
      });
    }
  }

  const tabStyle = (on: boolean): React.CSSProperties => ({ minHeight: 40, padding: "0 12px", border: 0, borderRadius: 999, background: on ? "var(--navy)" : "transparent", color: on ? "var(--on-navy)" : "var(--ink-2)", fontWeight: 600, fontSize: 13, cursor: "pointer", whiteSpace: "nowrap" });
  const unit = mode === "repay" || mode === "borrow" ? "feUSD" : t.branch;
  return (
    <Sheet title={`Felix · ${t.branch} trove`} onClose={onClose} locked={tx.running}>
      {!tx.steps.length && (
        <>
          <div role="tablist" style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 2, padding: 4, background: "var(--surface-2)", borderRadius: 20 }}>
            {TABS.map(([k, l]) => <button key={k} role="tab" aria-selected={mode === k} onClick={() => { setMode(k); setAmount(""); }} style={tabStyle(mode === k)}>{l}</button>)}
          </div>
          {(mode === "repay" || mode === "borrow" || mode === "add" || mode === "withdraw") && (
            <>
              <div style={{ background: "var(--surface-2)", borderRadius: 16, padding: "10px 14px", display: "flex", alignItems: "center", gap: 10 }}>
                <label htmlFor="famt" style={{ position: "absolute", left: -9999 }}>Amount</label>
                <input id="famt" inputMode="decimal" placeholder="0" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^0-9.]/g, ""))} className="num" style={{ flexGrow: 1, minWidth: 0, border: 0, background: "transparent", fontSize: 26, fontWeight: 600, minHeight: 44, outline: "none", color: "var(--ink)" }} />
                {(mode === "repay" || mode === "withdraw") && <button onClick={() => setAmount((mode === "repay" ? Math.max(0, Math.min(feUsd ?? 0, t.debt - FELIX_MIN_DEBT)) : maxWithdraw).toFixed(mode === "repay" ? 2 : 6))} className="btn btn-ghost" style={{ minHeight: 36, padding: "0 12px", fontSize: 13 }}>Max</button>}
                <span style={{ fontWeight: 600 }}>{unit}</span>
              </div>
              <div className="num" style={{ display: "flex", justifyContent: "space-between", fontSize: 12, color: "var(--muted)", flexWrap: "wrap", gap: 6 }}>
                <span>Debt {t.debt.toLocaleString(undefined, { maximumFractionDigits: 2 })} feUSD · Collateral {t.coll.toLocaleString(undefined, { maximumFractionDigits: 4 })} {t.branch}</span>
                {mode === "repay" && <span>Wallet {(feUsd ?? 0).toLocaleString(undefined, { maximumFractionDigits: 2 })} feUSD{(feUsd ?? 0) < qty ? <> · <a href="/app/swap?to=feUSD" style={{ color: "var(--aqua-deep)" }}>Swap for feUSD</a></> : null}</span>}
              </div>
            </>
          )}
          {mode === "rate" && (
            <div>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}><label htmlFor="frate2" className="label">New rate</label><span className="num" style={{ fontSize: 20, fontWeight: 600 }}>{(t.rate * 100).toFixed(1)}% → {rate.toFixed(1)}%</span></div>
              <input id="frate2" type="range" min={FELIX_MIN_RATE * 100} max={15} step={0.1} value={rate} onChange={(e) => setRate(Number(e.target.value))} style={{ width: "100%", minHeight: 44 }} />
              <div style={{ fontSize: 12, color: "var(--muted)", lineHeight: 1.5 }}>Lower rates are redeemed against first. Changing the rate again within a week can cost a small fee.</div>
            </div>
          )}
          {mode === "close" && <Notice tone="warn">Repays all {t.debt.toLocaleString(undefined, { maximumFractionDigits: 2 })} feUSD and returns {t.coll.toLocaleString(undefined, { maximumFractionDigits: 4 })} {t.branch} to your wallet. You have {(feUsd ?? 0).toLocaleString(undefined, { maximumFractionDigits: 2 })} feUSD.</Notice>}
          {fee != null && fee > 0 && <div className="num" style={{ display: "flex", justifyContent: "space-between", fontSize: 13, color: "var(--ink-2)" }}><span>Upfront fee</span><span>{fee.toFixed(2)} feUSD (added to debt)</span></div>}
          {mode !== "rate" && mode !== "close" && (
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", background: "var(--surface-2)", borderRadius: 14, padding: "10px 12px", fontSize: 14 }}>
              <span>Health factor</span>
              <span className="num" style={{ fontWeight: 600 }}>{t.healthFactor.toFixed(2)} → <span style={{ color: hfAfter >= 1.4 ? "var(--ok-fg)" : hfAfter >= 1.1 ? "var(--warn-fg)" : "var(--err-fg)" }}>{Number.isFinite(hfAfter) ? hfAfter.toFixed(2) : "∞"}</span></span>
            </div>
          )}
        </>
      )}
      <StepList steps={tx.steps} />
      {tx.error && <Notice tone="error">{tx.error}</Notice>}
      {tx.done && <Notice tone="ok">Done. Your Felix trove is updated.</Notice>}
      {tx.done ? <button onClick={() => { onDone(); onClose(); }} className="btn btn-dark" style={{ minHeight: 50 }}>Close</button> : (
        <button onClick={go} disabled={!!blocked || tx.running} className="btn btn-dark" style={{ minHeight: 50, opacity: blocked || tx.running ? 0.55 : 1 }}>
          {tx.running ? "Confirm in your wallet…" : blocked ?? (tx.error ? "Try again" : TABS.find(([k]) => k === mode)![1])}
        </button>
      )}
      <p style={{ margin: 0, fontSize: 12, color: "var(--muted)", lineHeight: 1.5 }}>Transactions go from your wallet straight to Felix on HyperEVM. Health factor after the change uses Felix&apos;s own oracle price.</p>
    </Sheet>
  );
}
