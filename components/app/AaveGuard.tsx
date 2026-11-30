"use client";
import { useState } from "react";
import { useAccount, usePublicClient } from "wagmi";
import { useQuery } from "@tanstack/react-query";
import { AAVE_GUARD, AAVE_MARKETS, aaveGuardAbi, erc20Abi, reserveTokensAbi, type LenderPosition } from "@/lib/aave";
import { usd } from "@/lib/format";
import { Notice, Sheet, StepList } from "./Sheet";
import { useSteps } from "./useSteps";
import { ratioPreview, ltvPreview, stopPreview } from "@/lib/guardPreview";
import { GuardPreview } from "./GuardPreview";

type Pick = { coll: LenderPosition["supplied"][number]; debt: LenderPosition["borrowed"][number] };
const pairOf = (p: LenderPosition): Pick | null => {
  const coll = [...p.supplied].filter((s) => s.collateral).sort((a, b) => b.amount - a.amount)[0];
  const debt = [...p.borrowed].sort((a, b) => b.amount - a.amount)[0];
  return coll && debt ? { coll, debt } : null;
};

export function useAaveGuard(p: LenderPosition) {
  const { address } = useAccount();
  const client = usePublicClient();
  const pair = pairOf(p);
  const m = AAVE_MARKETS[p.id];
  const q = useQuery({
    queryKey: ["aave-guard", p.id, address, pair?.coll.address, pair?.debt.address],
    enabled: !!AAVE_GUARD && !!address && !!client && !!pair && !!m,
    queryFn: async () => {
      const g = AAVE_GUARD as `0x${string}`;
      const k = await client!.readContract({ address: g, abi: aaveGuardAbi, functionName: "key", args: [m.pool, pair!.coll.address, pair!.debt.address] });
      const [guard, px, [aToken]] = await Promise.all([
        client!.readContract({ address: g, abi: aaveGuardAbi, functionName: "guards", args: [address!, k] }),
        client!.readContract({ address: g, abi: aaveGuardAbi, functionName: "price", args: [m.pool, pair!.coll.address] }),
        client!.readContract({ address: m.dataProvider, abi: reserveTokensAbi, functionName: "getReserveTokensAddresses", args: [pair!.coll.address] })
      ]);
      const allowance = await client!.readContract({ address: aToken, abi: erc20Abi, functionName: "allowance", args: [address!, g] });
      return { k, aToken, allowance, price: Number(px) / 1e8, trigger: Number(guard[0]) / 1e18, target: Number(guard[1]) / 1e18, stop: Number(guard[2]) / 1e8, take: Number(guard[3]) / 1e8, slippage: guard[4] / 100, active: guard[5] };
    }
  });
  return { pair, state: q.data, refetch: q.refetch };
}

/**
 * Auto-protect and stop-loss / take-profit for a HyperLend or HypurrFi loan (one collateral, one debt asset). The
 * borrower lets the AmphoraAaveGuard contract move their aToken; the contract only acts at their trigger and checks
 * the sale price against the lender's own oracle.
 */
export default function AaveGuard({ pos: p, onClose }: { pos: LenderPosition; onClose: () => void }) {
  const { address } = useAccount();
  const tx = useSteps(undefined, "borrow");
  const { pair, state, refetch } = useAaveGuard(p);
  const m = AAVE_MARKETS[p.id];
  const hf = p.healthFactor ?? 2;
  const [protect, setProtect] = useState(true);
  const [trigger, setTrigger] = useState(Math.max(1.05, Math.min(1.25, Math.floor((hf - 0.1) * 100) / 100)));
  const [target, setTarget] = useState(Math.max(1.5, Math.round((hf + 0.1) * 10) / 10));
  const [stop, setStop] = useState("");
  const [take, setTake] = useState("");
  const [slip, setSlip] = useState(1);
  if (!pair) return <Sheet title="Auto-protect and stops" onClose={onClose}><Notice tone="warn">This works for a loan with collateral and debt on {p.name}.</Notice></Sheet>;
  const px = state?.price ?? 0, s = Number(stop) || 0, t = Number(take) || 0;
  const prev = protect && px ? ratioPreview({ collUsd: p.collateralUsd, debtUsd: p.debtUsd, price: px, lt: p.liqThreshold, trigger, target }) : null;
  const stopPrev = s > 0 && s < px ? { price: s, ...stopPreview({ collUnits: pair.coll.amount, debtUsd: p.debtUsd, stop: s, slippagePct: slip }) } : null;
  const valid = !!state && (protect || s > 0 || t > 0) && (!protect || (trigger >= 1.02 && target >= trigger + 0.1)) && (s === 0 || s < px) && (t === 0 || t > px);
  async function save() {
    if (!state || !address) return;
    const g = AAVE_GUARD as `0x${string}`;
    const plan = [...(state.allowance > 10n ** 60n ? [] : [{ key: "approve", label: `Allow the guard to move your ${pair!.coll.symbol} collateral` }]), { key: "set", label: "Save guard" }];
    const ok = await tx.run(plan, async ({ send }) => {
      if (state.allowance <= 10n ** 60n) await send("approve", { address: state.aToken, abi: erc20Abi, functionName: "approve", args: [g, 2n ** 256n - 1n] });
      const wad = (x: number) => BigInt(Math.round(x * 1e4)) * 10n ** 14n, p8 = (x: number) => BigInt(Math.round(x * 1e8));
      await send("set", { address: g, abi: aaveGuardAbi, functionName: "setGuard", args: [m.pool, pair!.coll.address, pair!.debt.address, protect ? wad(trigger) : 0n, protect ? wad(target) : 0n, p8(s), p8(t), Math.round(slip * 100)] });
    }, () => p.debtUsd, { batch: true });
    if (ok) { await fetch("/api/aave-guard", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ user: address, lender: p.id, coll: pair!.coll.address, debt: pair!.debt.address }) }).catch(() => null); refetch(); }
  }
  async function off() {
    if (!state) return;
    const ok = await tx.run([{ key: "cancel", label: "Turn the guard off" }, { key: "revoke", label: "Remove the collateral permission" }], async ({ send }) => {
      await send("cancel", { address: AAVE_GUARD as `0x${string}`, abi: aaveGuardAbi, functionName: "cancel", args: [state.k] });
      await send("revoke", { address: state.aToken, abi: erc20Abi, functionName: "approve", args: [AAVE_GUARD as `0x${string}`, 0n] });
    }, () => p.debtUsd, { batch: true });
    if (ok) refetch();
  }
  const inp: React.CSSProperties = { padding: "10px 12px", borderRadius: 10, border: "1px solid var(--line)", background: "var(--surface)", color: "var(--ink)", fontSize: 15, width: "100%" };
  const num = (v: number, set: (n: number) => void, step: number) => <input className="num" style={{ ...inp, width: 90 }} type="number" step={step} value={v} onChange={(e) => set(Number(e.target.value))} />;
  return (
    <Sheet title={`Auto-protect and stops · ${p.name}`} onClose={onClose} locked={tx.running}>
      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <p style={{ margin: 0, fontSize: 14, lineHeight: 1.6, color: "var(--ink-2)" }}>For your {pair.coll.symbol} → {pair.debt.symbol} loan. Auto-protect sells just enough {pair.coll.symbol} to repay {pair.debt.symbol} when health drops to your trigger. A stop or take-profit repays the whole {pair.debt.symbol} loan with your {pair.coll.symbol} at your price and returns the rest. The contract checks the price against {p.name}&apos;s own oracle.</p>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 8 }}>
          {[["Health now", hf.toFixed(2)], [`${pair.coll.symbol} price`, px ? usd(px) : "…"], ["Guard", state?.active ? "on" : "off"]].map(([k, v]) => <div key={k} style={{ background: "var(--surface-2)", borderRadius: 12, padding: "8px 10px" }}><div style={{ fontSize: 11, color: "var(--muted)" }}>{k}</div><div className="num" style={{ fontSize: 15, fontWeight: 600 }}>{v}</div></div>)}
        </div>
        <label style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 14 }}><input type="checkbox" checked={protect} onChange={(e) => setProtect(e.target.checked)} />Auto-protect</label>
        {protect && <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", fontSize: 14 }}>Act at health {num(trigger, setTrigger, 0.05)} and bring it back to {num(target, setTarget, 0.1)}</div>}
        <label style={{ fontSize: 12, color: "var(--muted)", display: "flex", flexDirection: "column", gap: 4 }}>Stop-loss: close if {pair.coll.symbol} falls to (USD, empty for none)<input style={inp} inputMode="decimal" value={stop} onChange={(e) => setStop(e.target.value.replace(/[^0-9.]/g, ""))} /></label>
        <label style={{ fontSize: 12, color: "var(--muted)", display: "flex", flexDirection: "column", gap: 4 }}>Take-profit: close if {pair.coll.symbol} rises to (USD, empty for none)<input style={inp} inputMode="decimal" value={take} onChange={(e) => setTake(e.target.value.replace(/[^0-9.]/g, ""))} /></label>
        <GuardPreview prev={prev} asset={pair.coll.symbol} debtSymbol={pair.debt.symbol} ratioLabel="health" fmt={(x) => x.toFixed(2)} already={hf <= trigger} stop={stopPrev} />
        <label style={{ fontSize: 12, color: "var(--muted)", display: "flex", flexDirection: "column", gap: 4 }}>Worst sale price accepted vs oracle
          <span style={{ display: "flex", gap: 8, alignItems: "center" }}><input type="range" min={0.5} max={5} step={0.5} value={slip} onChange={(e) => setSlip(Number(e.target.value))} style={{ flex: 1 }} /><b className="num" style={{ color: "var(--ink)", minWidth: 50, textAlign: "right" }}>{slip}%</b></span></label>
        <Notice tone="warn">Checked every 5 minutes; a fast crash can still beat it, so keep liquidation alerts on. The permission lets the guard move your {pair.coll.symbol} aToken only through its own rules; turning the guard off also removes it. No fee.</Notice>
        <StepList steps={tx.steps} />
        {tx.error && <Notice tone="error">{tx.error}</Notice>}
        <button onClick={save} disabled={!valid || tx.running} className="btn btn-dark" style={{ minHeight: 50 }}>{tx.running ? "Confirm in your wallet…" : !state ? "Checking…" : state.active ? "Update guard" : "Turn on"}</button>
        {state?.active && <button onClick={off} disabled={tx.running} className="btn btn-ghost" style={{ minHeight: 46 }}>Turn off</button>}
      </div>
    </Sheet>
  );
}
