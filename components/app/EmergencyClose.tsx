"use client";
import { useMemo, useState } from "react";
import { useAccount } from "wagmi";
import { AAVE_MARKETS, erc20Abi, reserveTokensAbi, type LenderPosition } from "@/lib/aave";
import { FELIX, borrowerOpsManageAbi, type FelixTrove } from "@/lib/felix";
import { MIGRATOR, MORPHO, MORPHO_SWAP, migratorExtraAbi, morphoAbi, morphoSwapAbi, toParams, type MorphoPosition } from "@/lib/morpho";
import { usd } from "@/lib/format";
import { Notice, Sheet, StepList } from "./Sheet";
import { useSteps } from "./useSteps";

const MAX = 2n ** 256n - 1n;
type Leg = { key: string; label: string; kind: "morpho" | "aave" | "felix"; debtUsd: number; collUsd: number; ok: boolean; why?: string; m?: MorphoPosition; a?: LenderPosition; f?: FelixTrove };

async function build(tokenIn: string, tokenOut: string, amountIn: bigint, sender: string, slippageBps: number) {
  const q = await fetch(`/api/swap/quote?tokenIn=${tokenIn}&tokenOut=${tokenOut}&amountIn=${amountIn}`).then((r) => r.json());
  if (!q.routeSummary) throw new Error(q.error ?? "No swap route");
  const b = await fetch("/api/swap/build", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ routeSummary: q.routeSummary, sender, slippageBps }) }).then((r) => r.json());
  if (!b.data) throw new Error(b.error ?? "Could not build swap");
  return { data: b.data as `0x${string}`, amountOut: BigInt(b.amountOut) };
}

/**
 * The emergency button: close every loan the wallet has, each in one transaction where Amphora can do it from the
 * collateral alone (Morpho via the swap helper, HyperLend / HypurrFi via the migrator), and Felix troves when the wallet
 * already holds the feUSD. Collateral is sold for the debt token on KyberSwap within the slippage limit; what is left
 * comes back to the wallet.
 */
export default function EmergencyClose({ loans, onClose, onDone }: { loans: { positions?: LenderPosition[]; morpho?: MorphoPosition[]; felix?: FelixTrove[] }; onClose: () => void; onDone: () => void }) {
  const { address } = useAccount();
  const tx = useSteps(undefined, "borrow");
  const [slip, setSlip] = useState(1);
  const legs = useMemo<Leg[]>(() => [
    ...(loans.morpho ?? []).filter((m) => m.debt > 0).map((m) => ({ key: `m:${m.market.id}`, label: `Morpho ${m.market.collateral.symbol}/${m.market.loan.symbol}`, kind: "morpho" as const, debtUsd: m.debtUsd, collUsd: m.collateralUsd, ok: !!MORPHO_SWAP, why: MORPHO_SWAP ? undefined : "not live yet", m })),
    ...(loans.positions ?? []).filter((p) => p.borrowed.length > 0).map((p) => {
      const single = p.borrowed.length === 1 && p.supplied.filter((s) => s.collateral).length === 1 && (p.id === "hyperlend" || p.id === "hypurrfi");
      return { key: `a:${p.id}`, label: p.name, kind: "aave" as const, debtUsd: p.debtUsd, collUsd: p.collateralUsd, ok: single && !!MIGRATOR, why: !MIGRATOR ? "not live yet" : single ? undefined : "several assets: close from its card", a: p };
    }),
    ...(loans.felix ?? []).map((f) => ({ key: `f:${f.id}`, label: `Felix ${f.branch} trove`, kind: "felix" as const, debtUsd: f.debt, collUsd: f.collUsd, ok: true, why: "needs feUSD in your wallet", f }))
  ], [loans]);
  const [pick, setPick] = useState<Set<string>>(() => new Set(legs.filter((l) => l.ok).map((l) => l.key)));
  const chosen = legs.filter((l) => pick.has(l.key) && l.ok);
  const back = chosen.reduce((a, l) => a + (l.collUsd * (1 - slip / 100) - l.debtUsd), 0);

  async function go() {
    if (!address) return;
    const plan = chosen.flatMap((l) => l.kind === "morpho"
      ? [{ key: `${l.key}:auth`, label: `Allow the swap helper on Morpho` }, { key: `${l.key}:close`, label: `Close ${l.label}` }, { key: `${l.key}:revoke`, label: "Remove the helper's permission" }]
      : l.kind === "aave" ? [{ key: `${l.key}:approve`, label: `Let the migrator move your ${l.label} collateral` }, { key: `${l.key}:close`, label: `Close ${l.label}` }]
      : [{ key: `${l.key}:close`, label: `Close ${l.label} with feUSD from your wallet` }]);
    const ok = await tx.run(plan, async ({ client, send, skip }) => {
      for (const l of chosen) {
        if (l.kind === "morpho") {
          const m = l.m!, helper = MORPHO_SWAP as `0x${string}`;
          const pos = await client.readContract({ address: MORPHO, abi: morphoAbi, functionName: "position", args: [m.market.id as `0x${string}`, address] });
          const r = await build(m.market.collateral.address, m.market.loan.address, pos[2], helper, Math.round(slip * 100));
          const authed = await client.readContract({ address: MORPHO, abi: morphoAbi, functionName: "isAuthorized", args: [address, helper] });
          if (authed) skip(`${l.key}:auth`); else await send(`${l.key}:auth`, { address: MORPHO, abi: morphoAbi, functionName: "setAuthorization", args: [helper, true] });
          await send(`${l.key}:close`, { address: helper, abi: morphoSwapAbi, functionName: "close", args: [toParams(m.market.params), r.data, (r.amountOut * BigInt(10_000 - Math.round(slip * 100))) / 10_000n] });
          await send(`${l.key}:revoke`, { address: MORPHO, abi: morphoAbi, functionName: "setAuthorization", args: [helper, false] });
        } else if (l.kind === "aave") {
          const p = l.a!, mk = AAVE_MARKETS[p.id], mg = MIGRATOR as `0x${string}`;
          const coll = p.supplied.find((s) => s.collateral)!, debt = p.borrowed[0];
          const [aT] = await client.readContract({ address: mk.dataProvider, abi: reserveTokensAbi, functionName: "getReserveTokensAddresses", args: [coll.address] });
          const al = await client.readContract({ address: aT, abi: erc20Abi, functionName: "allowance", args: [address, mg] });
          if (al > 10n ** 40n) skip(`${l.key}:approve`); else await send(`${l.key}:approve`, { address: aT, abi: erc20Abi, functionName: "approve", args: [mg, MAX] });
          const amt = await client.readContract({ address: aT, abi: erc20Abi, functionName: "balanceOf", args: [address] });
          const r = await build(coll.address, debt.address, amt, mg, Math.round(slip * 100));
          await send(`${l.key}:close`, { address: mg, abi: migratorExtraAbi, functionName: "closeAave", args: [mk.pool, coll.address, debt.address, r.data, (r.amountOut * BigInt(10_000 - Math.round(slip * 100))) / 10_000n] });
        } else {
          const f = l.f!, b = FELIX.branches[f.branch];
          const have = await client.readContract({ address: FELIX.feUSD, abi: erc20Abi, functionName: "balanceOf", args: [address] });
          if (Number(have) / 1e18 < f.debt * 1.001) { skip(`${l.key}:close`); continue; }
          await send(`${l.key}:close`, { address: b.bo, abi: borrowerOpsManageAbi, functionName: "closeTrove", args: [BigInt(f.id)] });
        }
      }
    }, () => chosen.reduce((a, l) => a + l.debtUsd, 0));
    if (ok) onDone();
  }

  return (
    <Sheet title="Emergency: close my loans" onClose={onClose} locked={tx.running}>
      {!tx.steps.length && (
        <>
          <div style={{ fontSize: 14, color: "var(--ink-2)" }}>Each loan is repaid with its own collateral and closed; what is left comes back to your wallet in the debt token.</div>
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            {legs.map((l) => (
              <label key={l.key} style={{ display: "flex", alignItems: "center", gap: 10, background: "var(--surface-2)", borderRadius: 12, padding: "9px 12px", fontSize: 14, opacity: l.ok ? 1 : 0.55 }}>
                <input type="checkbox" disabled={!l.ok} checked={pick.has(l.key) && l.ok} onChange={(e) => { const n = new Set(pick); if (e.target.checked) n.add(l.key); else n.delete(l.key); setPick(n); }} />
                <span style={{ flex: 1 }}><b>{l.label}</b><span style={{ display: "block", fontSize: 12, color: "var(--muted)" }}>debt {usd(l.debtUsd, true)} · collateral {usd(l.collUsd, true)}{l.why ? ` · ${l.why}` : ""}</span></span>
              </label>
            ))}
          </div>
          <label style={{ fontSize: 12, color: "var(--muted)", display: "flex", flexDirection: "column", gap: 4 }}>Worst sale price accepted
            <span style={{ display: "flex", gap: 8, alignItems: "center" }}><input type="range" min={0.5} max={5} step={0.5} value={slip} onChange={(e) => setSlip(Number(e.target.value))} style={{ flex: 1 }} /><b className="num" style={{ color: "var(--ink)", minWidth: 50, textAlign: "right" }}>{slip}%</b></span></label>
          <div className="num" style={{ display: "flex", justifyContent: "space-between", fontSize: 14, fontWeight: 600 }}><span>Back to you, at worst</span><span>≈ {usd(Math.max(0, back))}</span></div>
          <Notice tone="warn">This sells your collateral at today&apos;s market price, which in a crash may be well below what you paid. Each loan closes in its own transaction, in the order shown; if one fails, the ones before it stay closed.</Notice>
          <button onClick={go} disabled={!chosen.length || tx.running} className="btn" style={{ minHeight: 50, background: "var(--err-fg)", color: "#fff" }}>{chosen.length ? `Close ${chosen.length} loan${chosen.length > 1 ? "s" : ""} now` : "Nothing selected"}</button>
        </>
      )}
      <StepList steps={tx.steps} />
      {tx.error && <Notice tone="error">{tx.error}</Notice>}
      {tx.done && <Notice tone="ok">Done. Check the Dashboard for what is left.</Notice>}
      {tx.done && <button onClick={onClose} className="btn btn-dark" style={{ minHeight: 50 }}>Close</button>}
    </Sheet>
  );
}
