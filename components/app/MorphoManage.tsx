"use client";
import { useEffect, useState } from "react";
import { useAccount, usePublicClient } from "wagmi";
import { formatUnits, parseUnits, type Address } from "viem";
import { erc20Abi, wethAbi } from "@/lib/aave";
import { hyperEvm } from "@/lib/chains";
import { MORPHO, morphoAbi, toParams, type MorphoPosition } from "@/lib/morpho";
import { Notice, Sheet, StepList } from "./Sheet";
import { useSteps } from "./useSteps";

type Mode = "repay" | "add" | "withdraw" | "rescue";
const WHYPE = "0x5555555555555555555555555555555555555555";
const TARGET_HF = 1.5;

/** Repay, add or withdraw collateral on a Morpho Blue loan. "rescue" pre-fills the repay that lifts health to 1.5. */
export default function MorphoManage({ pos: p, initial = "repay", onClose, onDone }: { pos: MorphoPosition; initial?: Mode; onClose: () => void; onDone: () => void }) {
  const m = p.market;
  const { address } = useAccount();
  const client = usePublicClient({ chainId: hyperEvm.id });
  const tx = useSteps(undefined, "borrow");
  const [mode, setMode] = useState<Mode>(initial === "rescue" ? "repay" : initial);
  const [bal, setBal] = useState<{ loan: number; coll: number; native: number } | null>(null);
  // Price of collateral in loan units, from the position itself (oracle-based).
  const px = p.collateral > 0 ? p.collateralUsd / m.loan.priceUsd / p.collateral : 0;
  const rescueRepay = Math.max(0, p.debt - (p.collateral * px * m.lltv) / TARGET_HF);
  const rescueAdd = px > 0 ? Math.max(0, (p.debt * TARGET_HF) / (m.lltv * px) - p.collateral) : 0;
  const [amount, setAmount] = useState(initial === "rescue" ? (Math.ceil(rescueRepay * 100) / 100).toString() : "");

  useEffect(() => {
    if (!address || !client) return;
    Promise.all([
      client.readContract({ address: m.loan.address, abi: erc20Abi, functionName: "balanceOf", args: [address] }),
      client.readContract({ address: m.collateral.address, abi: erc20Abi, functionName: "balanceOf", args: [address] }),
      client.getBalance({ address })
    ]).then(([a, b, c]) => setBal({ loan: Number(formatUnits(a, m.loan.decimals)), coll: Number(formatUnits(b, m.collateral.decimals)), native: Number(formatUnits(c, 18)) })).catch(() => {});
  }, [address, client, tx.done]); // eslint-disable-line react-hooks/exhaustive-deps

  const isHype = m.collateral.address.toLowerCase() === WHYPE;
  const qty = Number(amount) || 0;
  const full = mode === "repay" && qty >= p.debt - 1e-6;
  const newDebt = mode === "repay" ? Math.max(0, p.debt - qty) : p.debt;
  const newColl = mode === "add" ? p.collateral + qty : mode === "withdraw" ? p.collateral - qty : p.collateral;
  const hfAfter = newDebt > 0 ? (newColl * px * m.lltv) / newDebt : Infinity;
  const maxWithdraw = p.debt > 0 ? Math.max(0, p.collateral - (p.debt * 1.25) / (px * m.lltv)) : p.collateral;
  const walletColl = (bal?.coll ?? 0) + (isHype ? Math.max(0, (bal?.native ?? 0) - 0.05) : 0);
  const blocked =
    qty <= 0 ? "Enter an amount" :
    mode === "repay" ? (qty > p.debt + 1e-6 ? "More than you owe" : (bal?.loan ?? 0) < Math.min(qty, p.debt) * (full ? 1.001 : 1) ? `Not enough ${m.loan.symbol} in your wallet` : null) :
    mode === "add" ? (qty > walletColl ? `Not enough ${isHype ? "HYPE" : m.collateral.symbol} in your wallet` : null) :
    qty > maxWithdraw ? "Would leave the loan too close to liquidation" : null;

  const plan =
    mode === "repay" ? [{ key: "approve", label: `Approve ${m.loan.symbol}` }, { key: "repay", label: full ? `Repay all ${m.loan.symbol} debt` : `Repay ${qty} ${m.loan.symbol}` }] :
    mode === "add" ? [...(isHype ? [{ key: "wrap", label: "Wrap HYPE to WHYPE" }] : []), { key: "approve", label: `Approve ${m.collateral.symbol}` }, { key: "add", label: `Add ${qty} ${m.collateral.symbol}` }] :
    [{ key: "withdraw", label: `Withdraw ${qty} ${m.collateral.symbol}` }, ...(isHype ? [{ key: "unwrap", label: "Unwrap WHYPE to HYPE" }] : [])];

  async function go() {
    if (!address) return;
    const params = toParams(m.params);
    const ok = await tx.run(plan, async ({ client, send, skip }) => {
      if (mode === "repay") {
        const shares = (await client.readContract({ address: MORPHO, abi: morphoAbi, functionName: "position", args: [m.id as `0x${string}`, address] }))[1];
        const need = full ? parseUnits((p.debt * 1.001 + 1 / 10 ** m.loan.decimals).toFixed(m.loan.decimals), m.loan.decimals) : parseUnits(qty.toFixed(m.loan.decimals), m.loan.decimals);
        const allowance = await client.readContract({ address: m.loan.address, abi: erc20Abi, functionName: "allowance", args: [address, MORPHO] });
        if (allowance >= need) skip("approve"); else await send("approve", { address: m.loan.address, abi: erc20Abi, functionName: "approve", args: [MORPHO, need] });
        // Full repay by shares so no dust debt is left behind.
        await send("repay", { address: MORPHO, abi: morphoAbi, functionName: "repay", args: full ? [params, 0n, shares, address, "0x"] : [params, need, 0n, address, "0x"] });
      } else if (mode === "add") {
        const wei = parseUnits(qty.toFixed(Math.min(8, m.collateral.decimals)), m.collateral.decimals);
        const have = await client.readContract({ address: m.collateral.address, abi: erc20Abi, functionName: "balanceOf", args: [address] });
        if (isHype) { if (have >= wei) skip("wrap"); else await send("wrap", { address: WHYPE as Address, abi: wethAbi, functionName: "deposit", value: wei - have }); }
        const allowance = await client.readContract({ address: m.collateral.address, abi: erc20Abi, functionName: "allowance", args: [address, MORPHO] });
        if (allowance >= wei) skip("approve"); else await send("approve", { address: m.collateral.address, abi: erc20Abi, functionName: "approve", args: [MORPHO, wei] });
        await send("add", { address: MORPHO, abi: morphoAbi, functionName: "supplyCollateral", args: [params, wei, address, "0x"] });
      } else {
        const wei = parseUnits(qty.toFixed(Math.min(8, m.collateral.decimals)), m.collateral.decimals);
        await send("withdraw", { address: MORPHO, abi: morphoAbi, functionName: "withdrawCollateral", args: [params, wei, address, address] });
        if (isHype) await send("unwrap", { address: WHYPE as Address, abi: wethAbi, functionName: "withdraw", args: [wei] });
      }
    }, () => qty * (mode === "repay" ? m.loan.priceUsd : m.collateral.priceUsd), { batch: true });
    if (ok) onDone();
  }

  return (
    <Sheet title={`Morpho · ${m.collateral.symbol}/${m.loan.symbol}`} onClose={onClose} locked={tx.running}>
      {initial === "rescue" && !tx.steps.length && p.healthFactor != null && p.healthFactor < TARGET_HF && (
        <Notice tone="warn">Health is {p.healthFactor.toFixed(2)}. Repaying about {rescueRepay.toFixed(2)} {m.loan.symbol}, or adding about {rescueAdd.toFixed(4)} {m.collateral.symbol}, brings it back to {TARGET_HF}.</Notice>
      )}
      {!tx.steps.length && (
        <>
          <div role="tablist" style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 6, background: "var(--surface-2)", padding: 4, borderRadius: 14 }}>
            {(["repay", "add", "withdraw"] as Mode[]).map((k) => (
              <button key={k} role="tab" aria-selected={mode === k} onClick={() => { setMode(k); setAmount(k === "repay" && initial === "rescue" ? (Math.ceil(rescueRepay * 100) / 100).toString() : k === "add" && initial === "rescue" ? (Math.ceil(rescueAdd * 1e4) / 1e4).toString() : ""); }}
                style={{ minHeight: 40, border: 0, borderRadius: 10, cursor: "pointer", fontWeight: 600, fontSize: 14, background: mode === k ? "var(--surface)" : "transparent", color: "var(--ink)" }}>{k[0].toUpperCase() + k.slice(1)}</button>
            ))}
          </div>
          <div>
            <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, color: "var(--muted)", marginBottom: 6 }}>
              <span>{mode === "repay" ? `Owed ${p.debt.toFixed(2)} ${m.loan.symbol}` : mode === "add" ? `Wallet ${walletColl.toFixed(4)} ${isHype ? "HYPE" : m.collateral.symbol}` : `Up to ${maxWithdraw.toFixed(4)} ${m.collateral.symbol}`}</span>
              <button onClick={() => setAmount(String(mode === "repay" ? Math.min(p.debt, bal?.loan ?? 0) : mode === "add" ? Math.floor(walletColl * 1e6) / 1e6 : Math.floor(maxWithdraw * 1e6) / 1e6))} style={{ border: 0, background: "transparent", color: "var(--aqua-deep)", fontWeight: 600, cursor: "pointer", minHeight: 32 }}>Max</button>
            </div>
            <input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^0-9.]/g, ""))} placeholder="0.0" aria-label="Amount"
              className="num" style={{ width: "100%", minHeight: 52, fontSize: 22, borderRadius: 14, border: "1px solid var(--line-2)", padding: "0 14px", background: "var(--surface)", color: "var(--ink)" }} />
          </div>
          <div className="num" style={{ display: "flex", justifyContent: "space-between", fontSize: 13, color: "var(--ink-2)" }}><span>Health after</span><span>{Number.isFinite(hfAfter) ? hfAfter.toFixed(2) : "∞ (no debt)"}</span></div>
        </>
      )}
      <StepList steps={tx.steps} />
      {tx.error && <Notice tone="error">{tx.error}</Notice>}
      {tx.done && <Notice tone="ok">Done. Your Morpho loan is updated.</Notice>}
      {tx.done ? <button onClick={onClose} className="btn btn-dark" style={{ minHeight: 50 }}>Close</button> : (
        <button onClick={go} disabled={!!blocked || tx.running} className="btn btn-dark" style={{ minHeight: 50, opacity: blocked || tx.running ? 0.55 : 1 }}>{tx.running ? "Confirm in your wallet…" : blocked ?? (tx.error ? "Try again" : `Start · ${plan.length} step${plan.length > 1 ? "s" : ""}`)}</button>
      )}
    </Sheet>
  );
}
