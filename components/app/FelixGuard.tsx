"use client";
import { useState } from "react";
import { useAccount, usePublicClient } from "wagmi";
import { useQuery } from "@tanstack/react-query";
import { FELIX, FELIX_GUARD, felixGuardAbi, managersAbi, type FelixTrove } from "@/lib/felix";
import { usd } from "@/lib/format";
import { Notice, Sheet, StepList } from "./Sheet";
import { useSteps } from "./useSteps";
import { ratioPreview, ltvPreview, stopPreview } from "@/lib/guardPreview";
import { GuardPreview } from "./GuardPreview";

const USDC = "0xb88339CB7199b77E23DB6E890353E22632Ba630f";

/**
 * Auto-protect and stop-loss / take-profit for a Felix trove (HYPE and kHYPE branches). The owner makes
 * AmphoraFelixGuard the trove's add and remove manager (collateral it takes out comes to the guard, never elsewhere)
 * and saves the guard's settings; turning it off hands both roles back to the owner.
 */
export default function FelixGuard({ trove: t, onClose }: { trove: FelixTrove; onClose: () => void }) {
  const { address } = useAccount();
  const client = usePublicClient();
  const tx = useSteps(undefined, "borrow");
  const b = FELIX.branches[t.branch];
  const icr = t.debt > 0 ? (t.coll * t.price) / t.debt : 99;
  const [protect, setProtect] = useState(true);
  const [trigger, setTrigger] = useState(Math.max(1.4, Math.floor((icr - 0.15) * 100) / 100));
  const [target, setTarget] = useState(Math.round((Math.max(icr, trigger + 0.2) + 0.1) * 10) / 10);
  const [stop, setStop] = useState("");
  const [take, setTake] = useState("");
  const [slip, setSlip] = useState(1);
  const q = useQuery({
    queryKey: ["felix-guard", t.id, address],
    enabled: !!FELIX_GUARD && !!client && !!address,
    queryFn: async () => {
      const g = FELIX_GUARD as `0x${string}`, id = BigInt(t.id);
      const [guard, rm, am] = await Promise.all([
        client!.readContract({ address: g, abi: felixGuardAbi, functionName: "guards", args: [b.collIndex, id] }),
        client!.readContract({ address: b.bo, abi: managersAbi, functionName: "removeManagerReceiverOf", args: [id] }),
        client!.readContract({ address: b.bo, abi: managersAbi, functionName: "addManagerOf", args: [id] })
      ]);
      const managed = rm[0].toLowerCase() === g.toLowerCase() && rm[1].toLowerCase() === g.toLowerCase() && am.toLowerCase() === g.toLowerCase();
      return { active: guard[6], managed };
    }
  });
  // feUSD trades thin: a stop has to buy the whole debt in feUSD, so show how much that costs today.
  const depth = useQuery({
    queryKey: ["feusd-depth", Math.round(t.debt)],
    staleTime: 120_000,
    queryFn: async () => {
      const amt = BigInt(Math.ceil(t.debt * 1e6));
      const r = await (await fetch(`/api/swap/quote?tokenIn=${USDC}&tokenOut=${FELIX.feUSD}&amountIn=${amt}`)).json();
      return r.routeSummary ? 1 - Number(r.routeSummary.amountOut) / 1e18 / t.debt : null;
    }
  });
  const s = Number(stop) || 0, tk = Number(take) || 0;
  const prev = protect ? ratioPreview({ collUsd: t.coll * t.price, debtUsd: t.debt, price: t.price, lt: 1, trigger, target }) : null;
  const stopPrev = s > 0 && s < t.price ? { price: s, ...stopPreview({ collUnits: t.coll, debtUsd: t.debt * (1 + (depth.data ?? 0)), stop: s, slippagePct: slip }) } : null;
  const branchOk = t.branch === "HYPE" || t.branch === "kHYPE";
  const valid = branchOk && !!q.data && (protect || s > 0 || tk > 0) && (!protect || (trigger >= 1.05 && target >= trigger + 0.1)) && (s === 0 || s < t.price) && (tk === 0 || tk > t.price);

  async function save() {
    if (!address || !q.data) return;
    const g = FELIX_GUARD as `0x${string}`, id = BigInt(t.id);
    const wad = (x: number) => BigInt(Math.round(x * 1e4)) * 10n ** 14n;
    const plan = [...(q.data.managed ? [] : [{ key: "add", label: "Let the guard repay this trove" }, { key: "rm", label: "Let the guard take collateral out (to itself only)" }]), { key: "set", label: "Save guard" }];
    const ok = await tx.run(plan, async ({ send }) => {
      if (!q.data!.managed) {
        await send("add", { address: b.bo, abi: managersAbi, functionName: "setAddManager", args: [id, g] });
        await send("rm", { address: b.bo, abi: managersAbi, functionName: "setRemoveManagerWithReceiver", args: [id, g, g] });
      }
      await send("set", { address: g, abi: felixGuardAbi, functionName: "setGuard", args: [b.collIndex, id, protect ? wad(trigger) : 0n, protect ? wad(target) : 0n, wad(s), wad(tk), Math.round(slip * 100)] });
    }, () => t.collUsd, { batch: true });
    if (ok) { await fetch("/api/felix-guard", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ owner: address, branch: t.branch, troveId: t.id }) }).catch(() => null); q.refetch(); }
  }
  async function off() {
    if (!address) return;
    const g = FELIX_GUARD as `0x${string}`, id = BigInt(t.id);
    const ok = await tx.run([{ key: "cancel", label: "Turn the guard off" }, { key: "add", label: "Take back the repay role" }, { key: "rm", label: "Take back the collateral role" }], async ({ send }) => {
      await send("cancel", { address: g, abi: felixGuardAbi, functionName: "cancelGuard", args: [b.collIndex, id] });
      await send("add", { address: b.bo, abi: managersAbi, functionName: "setAddManager", args: [id, address] });
      await send("rm", { address: b.bo, abi: managersAbi, functionName: "setRemoveManagerWithReceiver", args: [id, address, address] });
    }, () => t.collUsd, { batch: true });
    if (ok) q.refetch();
  }
  const inp: React.CSSProperties = { padding: "10px 12px", borderRadius: 10, border: "1px solid var(--line)", background: "var(--surface)", color: "var(--ink)", fontSize: 15, width: "100%" };
  const num = (v: number, set: (n: number) => void, step: number) => <input className="num" style={{ ...inp, width: 90 }} type="number" step={step} value={v} onChange={(e) => set(Number(e.target.value))} />;

  return (
    <Sheet title={`Auto-protect and stops · Felix ${t.branch}`} onClose={onClose} locked={tx.running}>
      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        {!branchOk ? <Notice tone="warn">The guard covers the HYPE and kHYPE branches for now.</Notice> : (
          <>
            <p style={{ margin: 0, fontSize: 14, lineHeight: 1.6, color: "var(--ink-2)" }}>Auto-protect repays part of your feUSD with part of your {t.branch} when the collateral ratio drops to your trigger. A stop or take-profit closes the trove at your price and returns the rest in USDC. Prices are checked against Felix&apos;s own oracle.</p>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 8 }}>
              {[["Ratio now", `${(icr * 100).toFixed(0)}%`], [`${t.branch} price`, usd(t.price)], ["Guard", q.data?.active ? "on" : "off"]].map(([k, v]) => <div key={k} style={{ background: "var(--surface-2)", borderRadius: 12, padding: "8px 10px" }}><div style={{ fontSize: 11, color: "var(--muted)" }}>{k}</div><div className="num" style={{ fontSize: 15, fontWeight: 600 }}>{v}</div></div>)}
            </div>
            <label style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 14 }}><input type="checkbox" checked={protect} onChange={(e) => setProtect(e.target.checked)} />Auto-protect</label>
            {protect && <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", fontSize: 14 }}>Act at ratio {num(trigger, setTrigger, 0.05)} and bring it back to {num(target, setTarget, 0.1)} <span style={{ color: "var(--muted)", fontSize: 12 }}>(Felix liquidates at {t.mcr.toFixed(2)})</span></div>}
            <label style={{ fontSize: 12, color: "var(--muted)", display: "flex", flexDirection: "column", gap: 4 }}>Stop-loss: close if {t.branch} falls to (USD, empty for none)<input style={inp} inputMode="decimal" value={stop} onChange={(e) => setStop(e.target.value.replace(/[^0-9.]/g, ""))} /></label>
            <label style={{ fontSize: 12, color: "var(--muted)", display: "flex", flexDirection: "column", gap: 4 }}>Take-profit: close if {t.branch} rises to (USD, empty for none)<input style={inp} inputMode="decimal" value={take} onChange={(e) => setTake(e.target.value.replace(/[^0-9.]/g, ""))} /></label>
            <GuardPreview prev={prev} asset={t.branch} debtSymbol="feUSD" ratioLabel="collateral ratio" fmt={(x) => `${(x * 100).toFixed(0)}%`} already={icr <= trigger} stop={stopPrev} />
            <label style={{ fontSize: 12, color: "var(--muted)", display: "flex", flexDirection: "column", gap: 4 }}>Worst price accepted vs oracle (both swaps)
              <span style={{ display: "flex", gap: 8, alignItems: "center" }}><input type="range" min={0.5} max={5} step={0.5} value={slip} onChange={(e) => setSlip(Number(e.target.value))} style={{ flex: 1 }} /><b className="num" style={{ color: "var(--ink)", minWidth: 50, textAlign: "right" }}>{slip}%</b></span></label>
            {depth.data != null && depth.data * 100 > slip && (s > 0 || tk > 0) && <Notice tone="warn">Buying {usd(t.debt, true)} of feUSD to close this trove costs about {(depth.data * 100).toFixed(1)}% today, more than your {slip}% limit, so a stop would not go through. Raise the limit, lower the debt, or use auto-protect only.</Notice>}
            <Notice tone="warn">Checked every 5 minutes. The guard becomes this trove&apos;s add and remove manager: it can only repay and take collateral out to itself under these rules, and pays everything back to you. Turning it off hands both roles back. No fee.</Notice>
            <StepList steps={tx.steps} />
            {tx.error && <Notice tone="error">{tx.error}</Notice>}
            <button onClick={save} disabled={!valid || tx.running} className="btn btn-dark" style={{ minHeight: 50 }}>{tx.running ? "Confirm in your wallet…" : !q.data ? "Checking…" : q.data.active ? "Update guard" : "Turn on"}</button>
            {q.data?.active && <button onClick={off} disabled={tx.running} className="btn btn-ghost" style={{ minHeight: 46 }}>Turn off</button>}
          </>
        )}
      </div>
    </Sheet>
  );
}
