"use client";
import { useMemo, useState } from "react";
import { useAccount } from "wagmi";
import { useQuery } from "@tanstack/react-query";
import { AAVE_MARKETS, erc20Abi } from "@/lib/aave";
import { AUTO_YIELD, autoYieldAbi, toParams, type MorphoPosition, type MorphoVault, type VaultPosition } from "@/lib/morpho";
import type { LenderPosition } from "@/lib/aave";
import { pct, usd } from "@/lib/format";
import { Notice, Sheet, StepList } from "./Sheet";
import { useSteps } from "./useSteps";

const MAX = 2n ** 256n - 1n;
type Grade = { key: string; grade: string };

/**
 * Earn → Auto-yield and auto-repay for Morpho vault deposits.
 *  - Auto-yield: the lender picks the vaults they accept (same asset); the keeper moves their deposit to the best
 *    paying one when it beats the current one by their gap, at most once a day.
 *  - Auto-repay: only the interest above today's value is taken, on a schedule, to repay a loan in the same token.
 */
export default function AutoYield() {
  const { address } = useAccount();
  const [open, setOpen] = useState<VaultPosition | null>(null);
  const mine = useQuery({ queryKey: ["morpho-user", address], enabled: !!address, queryFn: async () => (await (await fetch(`/api/morpho?user=${address}`)).json()) as { loans?: MorphoPosition[]; vaults?: VaultPosition[] } });
  if (!AUTO_YIELD || !address || !mine.data?.vaults?.length) return null;
  return (
    <div className="card" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}><div className="label">Your vault deposits</div><span style={{ fontSize: 12, color: "var(--muted)" }}>auto-yield · auto-repay</span></div>
      {mine.data.vaults.map((v) => (
        <button key={v.vault.address} onClick={() => setOpen(v)} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, border: 0, borderRadius: 12, padding: "10px 12px", background: "var(--surface-2)", color: "var(--ink)", cursor: "pointer", textAlign: "left" }}>
          <span><b>{v.vault.name}</b><span style={{ display: "block", fontSize: 12, color: "var(--muted)" }}>{usd(v.usd, true)} · {pct(v.vault.apy / 100, 2)}</span></span>
          <span style={{ fontSize: 13, fontWeight: 600, color: "var(--aqua-deep)" }}>Automate</span>
        </button>
      ))}
      {open && <AutoYieldSheet pos={open} loans={mine.data.loans ?? []} onClose={() => { setOpen(null); mine.refetch(); }} />}
    </div>
  );
}

function AutoYieldSheet({ pos, loans, onClose }: { pos: VaultPosition; loans: MorphoPosition[]; onClose: () => void }) {
  const { address } = useAccount();
  const tx = useSteps(undefined, "earn");
  const asset = pos.vault.asset;
  const all = useQuery({ queryKey: ["morpho-markets"], queryFn: async () => (await (await fetch("/api/morpho")).json()) as { vaults?: MorphoVault[] }, staleTime: 60_000 });
  const grades = useQuery({ queryKey: ["grades"], queryFn: async () => ((await (await fetch("/api/grades")).json()) as { grades?: Grade[] }).grades ?? [], staleTime: 300_000 });
  const aave = useQuery({ queryKey: ["lender-pos", address], enabled: !!address, queryFn: async () => ((await (await fetch(`/api/lenders?user=${address}`)).json()) as { positions?: LenderPosition[] }).positions ?? [] });
  const gradeOf = (v: MorphoVault) => grades.data?.find((g) => g.key.toLowerCase() === v.address.toLowerCase())?.grade;
  const same = useMemo(() => (all.data?.vaults ?? []).filter((v) => v.asset.address.toLowerCase() === asset.address.toLowerCase()).sort((a, b) => b.apy - a.apy), [all.data, asset.address]);
  const [picked, setPicked] = useState<Set<string>>(new Set([pos.vault.address.toLowerCase()]));
  const [gap, setGap] = useState(0.5);
  const [mode, setMode] = useState<"yield" | "repay">("yield");
  const loanOpts = useMemo(() => [
    ...loans.filter((l) => l.market.loan.address.toLowerCase() === asset.address.toLowerCase() && l.debt > 0).map((l) => ({ id: `m:${l.market.id}`, label: `Morpho ${l.market.collateral.symbol}/${l.market.loan.symbol} · ${l.debt.toFixed(2)}`, kind: "morpho" as const, l })),
    ...(aave.data ?? []).filter((p) => p.borrowed.some((b) => b.address.toLowerCase() === asset.address.toLowerCase())).map((p) => ({ id: `a:${p.id}`, label: `${p.name} · ${p.borrowed.find((b) => b.address.toLowerCase() === asset.address.toLowerCase())!.amount.toFixed(2)}`, kind: "aave" as const, p }))
  ], [loans, aave.data, asset.address]);
  const [loanId, setLoanId] = useState<string>("");
  const loan = loanOpts.find((x) => x.id === loanId) ?? loanOpts[0];
  const [minHarvest, setMinHarvest] = useState(10);
  const [every, setEvery] = useState(7);

  async function saveYield() {
    if (!address) return;
    const ay = AUTO_YIELD as `0x${string}`;
    const list = same.filter((v) => picked.has(v.address.toLowerCase()));
    const plan = [...list.map((v, i) => ({ key: `ap${i}`, label: `Allow moving your ${v.name} shares` })), { key: "set", label: `List ${list.length} vaults for auto-yield` }];
    const ok = await tx.run(plan, async ({ client, send, skip }) => {
      for (const [i, v] of list.entries()) {
        const al = await client.readContract({ address: v.address, abi: erc20Abi, functionName: "allowance", args: [address, ay] });
        if (al > 10n ** 40n) skip(`ap${i}`); else await send(`ap${i}`, { address: v.address, abi: erc20Abi, functionName: "approve", args: [ay, MAX] });
      }
      await send("set", { address: ay, abi: autoYieldAbi, functionName: "setVaults", args: [list.map((v) => v.address), true, 86_400n] });
    }, () => pos.usd, { batch: true });
    if (ok) await fetch("/api/auto-yield", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ user: address, asset: asset.address, minGapPts: gap }) }).catch(() => null);
  }
  async function saveRepay() {
    if (!address || !loan) return;
    const ay = AUTO_YIELD as `0x${string}`;
    const ok = await tx.run([{ key: "ap", label: `Allow taking yield from ${pos.vault.name}` }, { key: "set", label: "Save the repay plan" }], async ({ client, send, skip }) => {
      const al = await client.readContract({ address: pos.vault.address, abi: erc20Abi, functionName: "allowance", args: [address, ay] });
      if (al > 10n ** 40n) skip("ap"); else await send("ap", { address: pos.vault.address, abi: erc20Abi, functionName: "approve", args: [ay, MAX] });
      // Baseline = today's value: only what the deposit earns from now on is ever taken.
      const shares = await client.readContract({ address: pos.vault.address, abi: erc20Abi, functionName: "balanceOf", args: [address] });
      const baseline = await client.readContract({ address: pos.vault.address, abi: [{ type: "function", name: "convertToAssets", stateMutability: "view", inputs: [{ type: "uint256" }], outputs: [{ type: "uint256" }] }] as const, functionName: "convertToAssets", args: [shares] });
      const minH = BigInt(Math.round(minHarvest * 10 ** asset.decimals)), ev = BigInt(every * 86_400);
      if (loan.kind === "morpho") await send("set", { address: ay, abi: autoYieldAbi, functionName: "setRepayMorpho", args: [pos.vault.address, toParams(loan.l.market.params), baseline, minH, ev] });
      else await send("set", { address: ay, abi: autoYieldAbi, functionName: "setRepayAave", args: [pos.vault.address, AAVE_MARKETS[loan.p.id].pool, baseline, minH, ev] });
    }, () => pos.usd, { batch: true });
    if (ok) await fetch("/api/auto-yield", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ user: address, asset: asset.address, minGapPts: gap, repay: true }) }).catch(() => null);
  }

  return (
    <Sheet title={`Automate · ${pos.vault.name}`} onClose={onClose} locked={tx.running}>
      <div role="tablist" style={{ display: "flex", gap: 6 }}>
        {([["yield", "Auto-yield"], ["repay", "Auto-repay a loan"]] as const).map(([k, l]) => <button key={k} role="tab" aria-selected={mode === k} onClick={() => setMode(k)} className={mode === k ? "btn btn-dark" : "btn btn-ghost"} style={{ minHeight: 40, flex: 1, fontSize: 13 }}>{l}</button>)}
      </div>
      {!tx.steps.length && mode === "yield" && (
        <>
          <div style={{ fontSize: 14, color: "var(--ink-2)" }}>Pick the {asset.symbol} vaults you accept. Your deposit moves to the best paying one when it beats your current vault by your gap, at most once a day.</div>
          <div style={{ display: "flex", flexDirection: "column", gap: 6, maxHeight: 260, overflowY: "auto" }}>
            {same.map((v) => { const k = v.address.toLowerCase(), g = gradeOf(v); return (
              <label key={k} style={{ display: "flex", alignItems: "center", gap: 10, background: "var(--surface-2)", borderRadius: 12, padding: "8px 12px", fontSize: 14 }}>
                <input type="checkbox" checked={picked.has(k)} onChange={(e) => { const n = new Set(picked); if (e.target.checked) n.add(k); else n.delete(k); setPicked(n); }} />
                <span style={{ flex: 1 }}><b>{v.name}</b>{g && <span style={{ marginLeft: 6, fontSize: 11, color: "var(--muted)" }}>grade {g}</span>}<span style={{ display: "block", fontSize: 12, color: "var(--muted)" }}>{v.curator} · {usd(v.tvlUsd, true)}</span></span>
                <span className="num" style={{ fontWeight: 600 }}>{pct(v.apy / 100, 2)}</span>
              </label>
            ); })}
          </div>
          <label style={{ fontSize: 12, color: "var(--muted)", display: "flex", flexDirection: "column", gap: 4 }}>Move only when the better vault pays at least
            <span style={{ display: "flex", gap: 8, alignItems: "center" }}><input type="range" min={0.25} max={3} step={0.25} value={gap} onChange={(e) => setGap(Number(e.target.value))} style={{ flex: 1 }} /><b className="num" style={{ color: "var(--ink)", minWidth: 70, textAlign: "right" }}>+{gap} pts</b></span></label>
          <Notice tone="warn">The contract only moves your shares between the vaults you tick, same asset, back to you, and refuses a move that would lose more than 0.2%. You can untick vaults or revoke the share approvals any time.</Notice>
          <button onClick={saveYield} disabled={picked.size < 2 || tx.running} className="btn btn-dark" style={{ minHeight: 50 }}>{picked.size < 2 ? "Pick at least two vaults" : "Turn on auto-yield"}</button>
        </>
      )}
      {!tx.steps.length && mode === "repay" && (
        <>
          <div style={{ fontSize: 14, color: "var(--ink-2)" }}>Use what this deposit earns from today on to pay down a {asset.symbol} loan. Your principal ({usd(pos.usd, true)}) is never touched.</div>
          {loanOpts.length === 0 ? <Notice tone="warn">You have no {asset.symbol} loan on Morpho, HyperLend or HypurrFi to repay.</Notice> : (
            <>
              <select value={loan?.id} onChange={(e) => setLoanId(e.target.value)} style={{ padding: "10px 12px", borderRadius: 10, border: "1px solid var(--line)", background: "var(--surface)", color: "var(--ink)" }}>{loanOpts.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}</select>
              <div style={{ display: "flex", gap: 10, flexWrap: "wrap", fontSize: 14, alignItems: "center" }}>Every <input type="number" min={1} max={90} value={every} onChange={(e) => setEvery(Math.max(1, Number(e.target.value)))} style={{ width: 64, padding: "8px", borderRadius: 10, border: "1px solid var(--line)" }} /> days, once yield reaches <input type="number" min={1} value={minHarvest} onChange={(e) => setMinHarvest(Math.max(1, Number(e.target.value)))} style={{ width: 80, padding: "8px", borderRadius: 10, border: "1px solid var(--line)" }} /> {asset.symbol}</div>
              <Notice tone="warn">Only value above today&apos;s ({usd(pos.usd, true)}) is taken. If you add or withdraw later, save the plan again so the baseline follows. Anything above the loan&apos;s remaining debt comes back to your wallet.</Notice>
              <button onClick={saveRepay} disabled={tx.running} className="btn btn-dark" style={{ minHeight: 50 }}>Turn on auto-repay</button>
            </>
          )}
        </>
      )}
      <StepList steps={tx.steps} />
      {tx.error && <Notice tone="error">{tx.error}</Notice>}
      {tx.done && <Notice tone="ok">{mode === "yield" ? "Auto-yield is on." : "Auto-repay is on."}</Notice>}
      {tx.done && <button onClick={onClose} className="btn btn-dark" style={{ minHeight: 50 }}>Close</button>}
      <p style={{ margin: 0, fontSize: 11, color: "var(--muted)" }}>Checked every 30 minutes by Amphora&apos;s keeper. No fee.</p>
    </Sheet>
  );
}
