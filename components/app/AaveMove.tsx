"use client";
import { useMemo, useState } from "react";
import { useAccount } from "wagmi";
import { useQuery } from "@tanstack/react-query";
import { AAVE_MARKETS, BORROW_TOKENS, erc20Abi, reserveTokensAbi, type LenderPosition } from "@/lib/aave";
import { MIGRATOR, MORPHO, delegationAbi, migratorAbi, morphoAbi, toParams, type MorphoMarket } from "@/lib/morpho";
import { sizeDebtSwap } from "@/lib/debtSwap";
import { pct, usd } from "@/lib/format";
import { builder, quoteOut } from "./MorphoDebtSwap";
import { Notice, Sheet, StepList } from "./Sheet";
import { useSteps } from "./useSteps";

const MIN_HF = 1.15;
const MAX = 2n ** 256n - 1n;

/**
 * HyperLend / HypurrFi loan moves through AmphoraMigrator, one transaction each:
 *  - swap debt: repay the old debt asset and borrow another one in the same pool (credit delegation to the migrator);
 *  - move to Morpho: repay the pool debt with a Morpho flash loan, carry the collateral over and borrow it back on
 *    Morpho in the market with the same pair, usually at a lower rate.
 */
export default function AaveMove({ pos: p, onClose, onDone }: { pos: LenderPosition; onClose: () => void; onDone: () => void }) {
  const { address } = useAccount();
  const tx = useSteps(undefined, "borrow");
  const m = AAVE_MARKETS[p.id];
  const coll = [...p.supplied].filter((s) => s.collateral).sort((a, b) => b.amount - a.amount)[0];
  const debt = [...p.borrowed].sort((a, b) => b.amount - a.amount)[0];
  const single = p.borrowed.length === 1 && p.supplied.filter((s) => s.collateral).length === 1;
  const [mode, setMode] = useState<"morpho" | "debt">("morpho");
  const mk = useQuery({ queryKey: ["morpho-markets"], queryFn: async () => ((await (await fetch("/api/morpho")).json()) as { markets?: MorphoMarket[] }).markets ?? [], staleTime: 60_000 });
  const morphoTargets = useMemo(() => !coll || !debt ? [] : (mk.data ?? [])
    .filter((x) => x.collateral.address.toLowerCase() === coll.address.toLowerCase() && x.loan.address.toLowerCase() === debt.address.toLowerCase() && x.liquidityUsd > p.debtUsd * 1.1)
    .map((x) => ({ x, hf: (p.collateralUsd * x.lltv) / Math.max(1e-9, p.debtUsd) }))
    .sort((a, b) => a.x.borrowApy - b.x.borrowApy), [mk.data, coll, debt, p]);
  const debtTargets = Object.values(BORROW_TOKENS).filter((t) => debt && t.address.toLowerCase() !== debt.address.toLowerCase());
  const [selM, setSelM] = useState<string | null>(null);
  const [selD, setSelD] = useState<string | null>(null);
  const tm = morphoTargets.find((t) => t.x.id === selM) ?? morphoTargets[0];
  const td = debtTargets.find((t) => t.address === selD) ?? debtTargets[0];

  if (!coll || !debt || !m) return <Sheet title="Move this loan" onClose={onClose}><Notice tone="warn">This works for a loan with collateral and debt on {p.name}.</Notice></Sheet>;
  const blocked = !MIGRATOR ? "Not live yet" : !single ? "Works for one collateral and one debt asset" : mode === "morpho"
    ? (!tm ? (mk.isLoading ? "Loading markets…" : `No Morpho ${coll.symbol}/${debt.symbol} market can take it`) : tm.hf < MIN_HF ? `Health would be ${tm.hf.toFixed(2)}, below ${MIN_HF}` : null)
    : (!td ? "No other debt asset" : null);

  const planMorpho = [
    { key: "auth", label: "Allow Amphora's migrator on Morpho" },
    { key: "approve", label: `Let the migrator move your ${coll.symbol} on ${p.name}` },
    { key: "move", label: `Move the loan to Morpho ${coll.symbol}/${debt.symbol}` },
    { key: "revoke", label: "Remove the migrator's permissions" }
  ];
  const planDebt = [
    { key: "delegate", label: `Let the migrator borrow ${td?.symbol ?? ""} for you on ${p.name}` },
    { key: "swap", label: `Swap debt: ${debt.symbol} → ${td?.symbol ?? ""}` }
  ];

  async function go() {
    if (!address || !MIGRATOR) return;
    const mg = MIGRATOR;
    const ok = await tx.run(mode === "morpho" ? planMorpho : planDebt, async ({ client, send, skip }) => {
      if (mode === "morpho") {
        const [aToken] = await client.readContract({ address: m.dataProvider, abi: reserveTokensAbi, functionName: "getReserveTokensAddresses", args: [coll.address] });
        const authed = await client.readContract({ address: MORPHO, abi: morphoAbi, functionName: "isAuthorized", args: [address, mg] });
        if (authed) skip("auth"); else await send("auth", { address: MORPHO, abi: morphoAbi, functionName: "setAuthorization", args: [mg, true] });
        const al = await client.readContract({ address: aToken, abi: erc20Abi, functionName: "allowance", args: [address, mg] });
        if (al > 10n ** 40n) skip("approve"); else await send("approve", { address: aToken, abi: erc20Abi, functionName: "approve", args: [mg, MAX] });
        await send("move", { address: mg, abi: migratorAbi, functionName: "aaveToMorpho", args: [m.pool, toParams(tm!.x.params)] });
        await send("revoke", { address: MORPHO, abi: morphoAbi, functionName: "setAuthorization", args: [mg, false] });
      } else {
        const [, , vOld] = await client.readContract({ address: m.dataProvider, abi: reserveTokensAbi, functionName: "getReserveTokensAddresses", args: [debt.address] });
        const [, , vNew] = await client.readContract({ address: m.dataProvider, abi: reserveTokensAbi, functionName: "getReserveTokensAddresses", args: [td!.address] });
        const owed = await client.readContract({ address: vOld, abi: erc20Abi, functionName: "balanceOf", args: [address] });
        const s = await sizeDebtSwap(debt.address, td!.address, owed, quoteOut, builder(mg));
        await send("delegate", { address: vNew, abi: delegationAbi, functionName: "approveDelegation", args: [mg, s.maxBorrow] });
        await send("swap", { address: mg, abi: migratorAbi, functionName: "aaveDebtSwap", args: [m.pool, debt.address, td!.address, s.maxBorrow, s.swapData] });
      }
    }, () => p.debtUsd, { batch: true });
    if (ok) onDone();
  }

  return (
    <Sheet title="Move this loan" onClose={onClose} locked={tx.running}>
      {!tx.steps.length && (
        <>
          <div role="tablist" style={{ display: "flex", gap: 6 }}>
            {([["morpho", "Move to Morpho"], ["debt", "Swap debt"]] as const).map(([k, l]) => (
              <button key={k} role="tab" aria-selected={mode === k} onClick={() => setMode(k)} className={mode === k ? "btn btn-dark" : "btn btn-ghost"} style={{ minHeight: 40, flex: 1, fontSize: 13 }}>{l}</button>
            ))}
          </div>
          <div style={{ fontSize: 14, color: "var(--ink-2)" }}>Now on {p.name}: {coll.amount.toLocaleString(undefined, { maximumFractionDigits: 4 })} {coll.symbol} backing {debt.amount.toLocaleString(undefined, { maximumFractionDigits: 2 })} {debt.symbol}</div>
          {mode === "morpho" ? (
            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              {mk.isLoading && <div className="shim" style={{ height: 56, borderRadius: 14 }} />}
              {morphoTargets.slice(0, 5).map(({ x, hf }) => (
                <button key={x.id} onClick={() => setSelM(x.id)} aria-pressed={tm?.x.id === x.id} style={{ textAlign: "left", border: 0, cursor: "pointer", borderRadius: 14, padding: "10px 12px", background: tm?.x.id === x.id ? "var(--ok-bg)" : "var(--surface-2)", color: "var(--ink)" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", fontWeight: 600 }}><span>Morpho {x.collateral.symbol}/{x.loan.symbol}</span><span className="num">{pct(x.borrowApy / 100, 2)}</span></div>
                  <div className="num" style={{ fontSize: 12, color: "var(--muted)" }}>liq. LTV {pct(x.lltv, 0)} · {usd(x.liquidityUsd, true)} free · health after ≈ {hf.toFixed(2)}</div>
                </button>
              ))}
              <Notice tone="warn">One transaction: a Morpho flash loan repays your {debt.symbol} on {p.name}, your {coll.symbol} is withdrawn and supplied to Morpho, and the same debt is borrowed there to pay the flash loan back. No swap, no slippage. The last step removes the Morpho permission; you can also revoke the {coll.symbol} approval afterwards.</Notice>
            </div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              {debtTargets.map((t) => (
                <button key={t.address} onClick={() => setSelD(t.address)} aria-pressed={td?.address === t.address} style={{ textAlign: "left", border: 0, cursor: "pointer", borderRadius: 14, padding: "10px 12px", background: td?.address === t.address ? "var(--ok-bg)" : "var(--surface-2)", color: "var(--ink)", fontWeight: 600 }}>Owe {t.symbol} on {p.name}</button>
              ))}
              <Notice tone="warn">One transaction: your {debt.symbol} debt is flash-repaid, just enough {td?.symbol} is borrowed for you (you allow exactly that amount) and swapped on KyberSwap (0.5% limit) to cover it. Any surplus comes back in {debt.symbol}.</Notice>
            </div>
          )}
        </>
      )}
      <StepList steps={tx.steps} />
      {tx.error && <Notice tone="error">{tx.error}</Notice>}
      {tx.done && <Notice tone="ok">{mode === "morpho" ? `Done. Your loan now sits on Morpho ${coll.symbol}/${debt.symbol}.` : `Done. You now owe ${td?.symbol} on ${p.name}.`}</Notice>}
      {tx.done ? <button onClick={onClose} className="btn btn-dark" style={{ minHeight: 50 }}>Close</button> : (
        <button onClick={go} disabled={!!blocked || tx.running} className="btn btn-dark" style={{ minHeight: 50, opacity: blocked || tx.running ? 0.55 : 1 }}>{tx.running ? "Confirm in your wallet…" : blocked ?? (tx.error ? "Try again" : mode === "morpho" ? "Move to Morpho · 4 steps" : "Swap debt · 2 steps")}</button>
      )}
    </Sheet>
  );
}
