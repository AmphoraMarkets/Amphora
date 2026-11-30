"use client";
import { useMemo, useState } from "react";
import { useAccount, usePublicClient } from "wagmi";
import { useQuery } from "@tanstack/react-query";
import type { Hex } from "viem";
import { MORPHO, REFINANCER, morphoAbi, refinancerAbi, type MorphoMarket, type MorphoPosition } from "@/lib/morpho";
import { Notice, Sheet, StepList } from "./Sheet";
import { useSteps } from "./useSteps";
import { GradeBadge, useGrades } from "./GradeBadge";

const p100 = (n: number, d = 1) => `${(n * 100).toFixed(d)}%`;

export function useRefinance() {
  const { address } = useAccount();
  const client = usePublicClient();
  const q = useQuery({
    queryKey: ["refi", address],
    enabled: !!address && !!client && !!REFINANCER,
    queryFn: async () => {
      const [rule, ids, auth] = await Promise.all([
        client!.readContract({ address: REFINANCER as `0x${string}`, abi: refinancerAbi, functionName: "rules", args: [address!] }),
        client!.readContract({ address: REFINANCER as `0x${string}`, abi: refinancerAbi, functionName: "marketsOf", args: [address!] }),
        client!.readContract({ address: MORPHO, abi: morphoAbi, functionName: "isAuthorized", args: [address!, REFINANCER as `0x${string}`] })
      ]);
      return { gap: rule[0] / 100, maxLtv: rule[1] / 100, active: rule[2] && auth, auth, ids: ids.map((i) => i.toLowerCase()) };
    }
  });
  return { state: q.data, refetch: q.refetch };
}

/**
 * Auto-refinance for one Morpho loan: the borrower ticks the markets (same collateral and loan token) the loan may move
 * between, the minimum saving and the highest LTV they accept. Amphora's keeper then moves the whole loan to the
 * cheapest ticked market; the contract checks every limit against the markets' own IRMs and oracles.
 */
export default function AutoRefinance({ pos: p, onClose }: { pos: MorphoPosition; onClose: () => void }) {
  const { address } = useAccount();
  const tx = useSteps(undefined, "borrow");
  const { state, refetch } = useRefinance();
  const grades = useGrades();
  const all = useQuery({ queryKey: ["morpho-markets"], staleTime: 300_000, queryFn: async () => ((await (await fetch("/api/morpho")).json()) as { markets?: MorphoMarket[] }).markets ?? [] });
  const ltv = p.collateralUsd > 0 ? p.debtUsd / p.collateralUsd : 0;
  const peers = useMemo(() => (all.data ?? []).filter((m) => m.loan.address.toLowerCase() === p.market.loan.address.toLowerCase() && m.collateral.address.toLowerCase() === p.market.collateral.address.toLowerCase() && m.lltv > ltv + 0.03).sort((a, b) => a.borrowApy - b.borrowApy), [all.data, p, ltv]);
  const [picked, setPicked] = useState<string[] | null>(null);
  const sel = picked ?? (state?.ids.length ? state.ids : peers.filter((m) => m.id.toLowerCase() === p.market.id.toLowerCase() || (grades.data?.[`morpho:${m.id.toLowerCase()}`]?.grade ?? "C") <= "B").map((m) => m.id.toLowerCase()));
  const [gap, setGap] = useState(1);
  const [maxLtv, setMaxLtv] = useState(Math.min(90, Math.max(Math.ceil(ltv * 100) + 5, 60)));
  const on = !!state?.active;
  const set = new Set([...sel, p.market.id.toLowerCase()]);
  const valid = set.size >= 2 && set.size <= 10 && gap >= 0.1 && maxLtv >= 10 && maxLtv <= 95;

  async function save() {
    const plan = [...(state?.auth ? [] : [{ key: "auth", label: "Allow Amphora Refinancer on your Morpho position" }]), { key: "set", label: `Move between ${set.size} markets when ${gap} point${gap === 1 ? "" : "s"} cheaper` }];
    const ok = await tx.run(plan, async ({ send }) => {
      if (!state?.auth) await send("auth", { address: MORPHO, abi: morphoAbi, functionName: "setAuthorization", args: [REFINANCER as `0x${string}`, true] });
      await send("set", { address: REFINANCER as `0x${string}`, abi: refinancerAbi, functionName: "setRule", args: [[...set] as Hex[], Math.round(gap * 100), maxLtv * 100] });
    }, () => p.debtUsd, { batch: true });
    if (ok) { await fetch("/api/refinance", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ user: address }) }).catch(() => null); refetch(); }
  }
  async function off() {
    const ok = await tx.run([{ key: "cancel", label: "Turn auto-refinance off" }, { key: "revoke", label: "Remove the Refinancer's permission" }], async ({ send }) => {
      await send("cancel", { address: REFINANCER as `0x${string}`, abi: refinancerAbi, functionName: "cancel", args: [] });
      await send("revoke", { address: MORPHO, abi: morphoAbi, functionName: "setAuthorization", args: [REFINANCER as `0x${string}`, false] });
    }, () => p.debtUsd, { batch: true });
    if (ok) refetch();
  }
  const toggle = (id: string) => setPicked((x) => { const cur = x ?? sel; return cur.includes(id) ? cur.filter((y) => y !== id) : [...cur, id]; });

  return (
    <Sheet title="Auto-refinance" onClose={onClose} locked={tx.running}>
      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <p style={{ margin: 0, fontSize: 14, lineHeight: 1.6, color: "var(--ink-2)" }}>
          Tick the {p.market.collateral.symbol}/{p.market.loan.symbol} markets your loan may live in. When one is cheaper than where it sits by your minimum, counting the rate after your debt lands there, Amphora moves the whole loan in one transaction. Same collateral, no swap, no fee.
        </p>
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          {peers.map((m) => {
            const id = m.id.toLowerCase(), cur = id === p.market.id.toLowerCase();
            return (
              <label key={id} style={{ display: "flex", alignItems: "center", gap: 10, padding: "8px 10px", borderRadius: 12, background: "var(--surface-2)", fontSize: 14, cursor: cur ? "default" : "pointer" }}>
                <input type="checkbox" checked={cur || sel.includes(id)} disabled={cur} onChange={() => toggle(id)} />
                <span style={{ flex: 1 }}>liquidation at {p100(m.lltv)}{cur && <span style={{ color: "var(--muted)" }}> · your loan</span>}</span>
                <GradeBadge g={grades.data?.[`morpho:${id}`]} />
                <b className="num">{m.borrowApy.toFixed(2)}%</b>
              </label>
            );
          })}
          {peers.length < 2 && <Notice tone="warn">No other {p.market.collateral.symbol}/{p.market.loan.symbol} market can hold this loan at its current LTV.</Notice>}
        </div>
        <label style={{ fontSize: 12, color: "var(--muted)", display: "flex", flexDirection: "column", gap: 4 }}>Move only when cheaper by
          <span style={{ display: "flex", gap: 8, alignItems: "center" }}><input type="range" min={0.25} max={5} step={0.25} value={gap} onChange={(e) => setGap(Number(e.target.value))} style={{ flex: 1 }} /><b className="num" style={{ color: "var(--ink)", minWidth: 70, textAlign: "right" }}>{gap} pt APR</b></span></label>
        <label style={{ fontSize: 12, color: "var(--muted)", display: "flex", flexDirection: "column", gap: 4 }}>Highest LTV accepted in the new market
          <span style={{ display: "flex", gap: 8, alignItems: "center" }}><input type="range" min={Math.max(10, Math.ceil(ltv * 100))} max={95} step={1} value={maxLtv} onChange={(e) => setMaxLtv(Number(e.target.value))} style={{ flex: 1 }} /><b className="num" style={{ color: "var(--ink)", minWidth: 70, textAlign: "right" }}>{maxLtv}%</b></span></label>
        <Notice tone="ok">Checked every 30 minutes. A move only happens if it passes the contract&apos;s checks: approved market, same tokens, cheaper by your minimum after your debt is added, and LTV within your limit. A market with a lower liquidation line means less room before liquidation, so keep alerts on.</Notice>
        <StepList steps={tx.steps} />
        {tx.error && <Notice tone="error">{tx.error}</Notice>}
        <button onClick={save} disabled={!state || !valid || tx.running} className="btn btn-dark" style={{ minHeight: 50 }}>{tx.running ? "Confirm in your wallet…" : !state ? "Checking…" : on ? "Update auto-refinance" : "Turn auto-refinance on"}</button>
        {on && <button onClick={off} disabled={tx.running} className="btn btn-ghost" style={{ minHeight: 46 }}>Turn it off</button>}
      </div>
    </Sheet>
  );
}

export function AutoRefinanceButton({ onOpen }: { onOpen: () => void }) {
  const { state } = useRefinance();
  if (!REFINANCER) return null;
  return (
    <button onClick={onOpen} style={{ border: 0, background: "transparent", color: "var(--aqua-deep)", fontWeight: 600, fontSize: 13, cursor: "pointer", minHeight: 36, padding: 0, display: "inline-flex", alignItems: "center", gap: 6 }}>
      <span aria-hidden style={{ width: 8, height: 8, borderRadius: 99, background: state?.active ? "var(--aqua)" : "var(--line-2)" }} />Auto-refinance {state ? (state.active ? "on" : "off") : ""}
    </button>
  );
}
