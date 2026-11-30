"use client";
import { useState } from "react";
import { useAccount, usePublicClient } from "wagmi";
import { useQuery } from "@tanstack/react-query";
import type { Hex } from "viem";
import { MORPHO, PROTECTOR, morphoAbi, protectorAbi, toParams, type MorphoPosition } from "@/lib/morpho";
import { Notice, Sheet, StepList } from "./Sheet";
import { useSteps } from "./useSteps";
import { ratioPreview, ltvPreview, stopPreview } from "@/lib/guardPreview";
import { GuardPreview } from "./GuardPreview";

const p100 = (n: number, d = 0) => `${(n * 100).toFixed(d)}%`;

/** Reads a loan's auto-protect settings and whether the Protector is authorized on Morpho. */
export function useProtect(pos: MorphoPosition) {
  const { address } = useAccount();
  const client = usePublicClient();
  const q = useQuery({
    queryKey: ["protect", pos.market.id, address],
    enabled: !!address && !!client && !!PROTECTOR,
    queryFn: async () => {
      const [cfg, auth] = await Promise.all([
        client!.readContract({ address: PROTECTOR as `0x${string}`, abi: protectorAbi, functionName: "configs", args: [address!, pos.market.id as Hex] }),
        client!.readContract({ address: MORPHO, abi: morphoAbi, functionName: "isAuthorized", args: [address!, PROTECTOR as `0x${string}`] })
      ]);
      return { trigger: cfg[0] / 1e4, target: cfg[1] / 1e4, slippage: cfg[2] / 1e4, active: cfg[3] && auth, auth };
    }
  });
  return { state: q.data, refetch: q.refetch };
}

/**
 * Auto-protect for one Morpho loan: the borrower picks the LTV at which Amphora's keeper steps in and the LTV to return
 * to; the keeper then sells just enough collateral to repay debt down to it, with no liquidation penalty. The rules
 * live in the AmphoraProtector contract, so the keeper cannot sell more, act earlier, or accept a worse price.
 */
export default function AutoProtect({ pos: p, onClose }: { pos: MorphoPosition; onClose: () => void }) {
  const { address } = useAccount();
  const tx = useSteps(undefined, "borrow");
  const { state, refetch } = useProtect(p);
  const lltv = Number(p.market.params.lltv) / 1e18;
  const ltv = p.collateralUsd > 0 ? p.debtUsd / p.collateralUsd : 0;
  const maxTrigger = Math.floor((lltv - 0.03) * 100);
  const [trigger, setTrigger] = useState(Math.min(maxTrigger, Math.max(Math.ceil(ltv * 100) + 5, Math.round((lltv - 0.07) * 100))));
  const [target, setTarget] = useState(Math.max(10, Math.min(trigger - 8, Math.round(ltv * 100))));
  const [slip, setSlip] = useState(1);
  const on = !!state?.active;
  const valid = trigger <= maxTrigger && target + 5 <= trigger && target >= 10 && slip > 0 && slip <= 5;
  const prev = p.collateral > 0 ? ltvPreview({ collUsd: p.collateralUsd, debtUsd: p.debtUsd, price: p.collateralUsd / p.collateral, trigger: trigger / 100, target: target / 100 }) : null;

  async function save() {
    const plan = [
      ...(state?.auth ? [] : [{ key: "auth", label: "Allow Amphora Protector on your Morpho position" }]),
      { key: "set", label: `Act at ${trigger}% LTV, return to ${target}%` }
    ];
    const ok = await tx.run(plan, async ({ send }) => {
      if (!state?.auth) await send("auth", { address: MORPHO, abi: morphoAbi, functionName: "setAuthorization", args: [PROTECTOR as `0x${string}`, true] });
      await send("set", { address: PROTECTOR as `0x${string}`, abi: protectorAbi, functionName: "setProtection", args: [toParams(p.market.params), trigger * 100, target * 100, Math.round(slip * 100)] });
    }, () => p.debtUsd, { batch: true });
    if (ok) {
      await fetch("/api/protect", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ user: address, market: p.market.id }) }).catch(() => null);
      refetch();
    }
  }
  async function off() {
    const ok = await tx.run([{ key: "cancel", label: "Turn auto-protect off" }, { key: "revoke", label: "Remove the Protector's permission" }], async ({ send }) => {
      await send("cancel", { address: PROTECTOR as `0x${string}`, abi: protectorAbi, functionName: "cancel", args: [p.market.id as Hex] });
      await send("revoke", { address: MORPHO, abi: morphoAbi, functionName: "setAuthorization", args: [PROTECTOR as `0x${string}`, false] });
    }, () => p.debtUsd, { batch: true });
    if (ok) refetch();
  }

  const field = (label: string, value: number, set: (n: number) => void, min: number, max: number, step = 1, suffix = "%") => (
    <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 12, color: "var(--muted)" }}>
      {label}
      <span style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => set(Number(e.target.value))} style={{ flex: 1 }} aria-label={label} />
        <b className="num" style={{ color: "var(--ink)", fontSize: 15, minWidth: 48, textAlign: "right" }}>{value}{suffix}</b>
      </span>
    </label>
  );

  return (
    <Sheet title="Auto-protect" onClose={onClose} locked={tx.running}>
      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <p style={{ margin: 0, fontSize: 14, lineHeight: 1.6, color: "var(--ink-2)" }}>
          If this {p.market.collateral.symbol}/{p.market.loan.symbol} loan climbs to your trigger, Amphora sells just enough {p.market.collateral.symbol} to repay debt back down to your target, in one transaction and without the {p100(lltv)} liquidation and its penalty. The limits are enforced by the contract, not by us.
        </p>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 8 }}>
          {[["Your LTV", p100(ltv, 1)], ["Liquidation", p100(lltv, 1)], ["Status", on ? `On at ${p100(state!.trigger)}` : "Off"]].map(([k, v]) => (
            <div key={k} style={{ background: "var(--surface-2)", borderRadius: 12, padding: "8px 10px" }}><div style={{ fontSize: 11, color: "var(--muted)" }}>{k}</div><div className="num" style={{ fontSize: 15, fontWeight: 600 }}>{v}</div></div>
          ))}
        </div>
        {field("Act when LTV reaches", trigger, (n) => { setTrigger(n); if (target > n - 5) setTarget(n - 5); }, Math.max(15, Math.ceil(ltv * 100) + 1), maxTrigger)}
        {field("Bring it back to", target, setTarget, 10, trigger - 5)}
        {field("Worst price accepted vs oracle", slip, setSlip, 0.5, 5, 0.5)}
        <GuardPreview prev={prev} asset={p.market.collateral.symbol} debtSymbol={p.market.loan.symbol} ratioLabel="LTV" fmt={(x) => `${(x * 100).toFixed(1)}%`} already={ltv * 100 >= trigger} />
        {ltv * 100 >= trigger && <Notice tone="warn">Your loan is already above this trigger, so the keeper would act on its next check (within 5 minutes).</Notice>}
        <Notice tone="ok">Amphora&apos;s keeper checks every 5 minutes; a fast crash can still outrun it, so keep liquidation alerts on. It needs Morpho permission for the Amphora Protector contract, which can only do what your settings allow. No fee.</Notice>
        <StepList steps={tx.steps} />
        {tx.error && <Notice tone="error">{tx.error}</Notice>}
        <button onClick={save} disabled={!state || !valid || tx.running} className="btn btn-dark" style={{ minHeight: 50 }}>{tx.running ? "Confirm in your wallet…" : !state ? "Checking…" : on ? "Update auto-protect" : "Turn auto-protect on"}</button>
        {on && <button onClick={off} disabled={tx.running} className="btn btn-ghost" style={{ minHeight: 46 }}>Turn it off</button>}
      </div>
    </Sheet>
  );
}

export function AutoProtectButton({ pos, onOpen }: { pos: MorphoPosition; onOpen: () => void }) {
  const { state } = useProtect(pos);
  if (!PROTECTOR) return null;
  return (
    <button onClick={onOpen} style={{ border: 0, background: "transparent", color: "var(--aqua-deep)", fontWeight: 600, fontSize: 13, cursor: "pointer", minHeight: 36, padding: 0, display: "inline-flex", alignItems: "center", gap: 6 }}>
      <span aria-hidden style={{ width: 8, height: 8, borderRadius: 99, background: state?.active ? "var(--aqua)" : "var(--line-2)" }} />Auto-protect {state ? (state.active ? `at ${Math.round(state.trigger * 100)}%` : "off") : ""}
    </button>
  );
}
