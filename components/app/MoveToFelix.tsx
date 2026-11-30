"use client";
import { useState } from "react";
import { useAccount } from "wagmi";
import { useQuery } from "@tanstack/react-query";
import { AAVE_MARKETS, erc20Abi, reserveTokensAbi, type LenderPosition } from "@/lib/aave";
import { FELIX, FELIX_MIN_DEBT, FELIX_MIN_RATE, hintHelpersAbi, troveId, troveManagerAbi, type FelixBranch } from "@/lib/felix";
import { MIGRATOR, MORPHO, migratorAbi, morphoAbi, toParams, type MorphoPosition } from "@/lib/morpho";
import { sizeDebtSwap } from "@/lib/debtSwap";
import { usd } from "@/lib/format";
import { builder, quoteOut } from "./MorphoDebtSwap";
import { Notice, Sheet, StepList } from "./Sheet";
import { useSteps } from "./useSteps";

type Source = { kind: "morpho"; pos: MorphoPosition } | { kind: "aave"; pos: LenderPosition };
const MAX = 2n ** 256n - 1n;

/** Which Felix branch takes this collateral (the token must be the branch's own). */
export function felixBranchFor(collateral: string): FelixBranch | null {
  const c = collateral.toLowerCase();
  for (const [k, b] of Object.entries(FELIX.branches)) if (b.coll.toLowerCase() === c && k !== "BTC") return k as FelixBranch;
  return null;
}

/**
 * Move a Morpho or HyperLend / HypurrFi loan into a new Felix trove in one transaction: the old debt is flash-repaid,
 * the collateral goes into a trove the user owns at the rate they pick, and the trove's feUSD is swapped to repay.
 * Felix rates are set by the borrower (redemptions hit the lowest rates first), not by utilization.
 */
export default function MoveToFelix({ src, onClose, onDone }: { src: Source; onClose: () => void; onDone: () => void }) {
  const { address } = useAccount();
  const tx = useSteps(undefined, "borrow");
  const coll = src.kind === "morpho" ? { address: src.pos.market.collateral.address, symbol: src.pos.market.collateral.symbol, usd: src.pos.collateralUsd } : (() => { const s = [...src.pos.supplied].filter((x) => x.collateral).sort((a, b) => b.amount - a.amount)[0]; return s ? { address: s.address, symbol: s.symbol, usd: src.pos.collateralUsd } : null; })();
  const debt = src.kind === "morpho" ? { address: src.pos.market.loan.address, symbol: src.pos.market.loan.symbol, amount: src.pos.debt, decimals: src.pos.market.loan.decimals } : (() => { const d = [...src.pos.borrowed].sort((a, b) => b.amount - a.amount)[0]; return d ? { address: d.address, symbol: d.symbol, amount: d.amount, decimals: d.decimals } : null; })();
  const single = src.kind === "morpho" || (src.pos.borrowed.length === 1 && src.pos.supplied.filter((s) => s.collateral).length === 1);
  const branch = coll ? felixBranchFor(coll.address) : null;
  const [rate, setRate] = useState(6);
  // feUSD trades thin: show what swapping the trove's feUSD into the old debt costs today.
  const cost = useQuery({
    queryKey: ["felix-move-cost", debt?.address, Math.round(debt?.amount ?? 0)],
    enabled: !!debt && !!branch,
    staleTime: 120_000,
    queryFn: async () => {
      const bold = BigInt(Math.ceil(debt!.amount * 1e18));
      const out = await quoteOut(FELIX.feUSD, debt!.address, bold);
      return 1 - Number(out) / 10 ** debt!.decimals / debt!.amount;
    }
  });
  const icr = debt && coll ? coll.usd / debt.amount : 0;
  const blocked = !MIGRATOR ? "Not live yet" : !coll || !debt ? "Needs collateral and debt" : !branch ? `Felix has no ${coll.symbol} branch` : !single ? "Works for one collateral and one debt asset" : debt.amount < FELIX_MIN_DEBT ? `Felix troves start at ${FELIX_MIN_DEBT.toLocaleString()} feUSD` : rate < FELIX_MIN_RATE * 100 ? "Rate is below Felix's minimum" : icr < 1.5 ? "Collateral ratio would be under 150%; repay some first" : cost.data != null && cost.data > 0.03 ? `Swapping feUSD costs ${(cost.data * 100).toFixed(1)}% today` : null;
  const plan = src.kind === "morpho"
    ? [{ key: "auth", label: "Allow Amphora's migrator on Morpho" }, { key: "move", label: `Move to a Felix ${branch} trove at ${rate}%` }, { key: "revoke", label: "Remove the migrator's permission" }]
    : [{ key: "approve", label: `Let the migrator move your ${coll?.symbol}` }, { key: "move", label: `Move to a Felix ${branch} trove at ${rate}%` }];

  async function go() {
    if (!address || !MIGRATOR || !branch || !debt || !coll) return;
    const mg = MIGRATOR, b = FELIX.branches[branch];
    const ok = await tx.run(plan, async ({ client, send, skip }) => {
      let owed: bigint;
      if (src.kind === "morpho") {
        const [, , tba, tbs] = await client.readContract({ address: MORPHO, abi: morphoAbi, functionName: "market", args: [src.pos.market.id as `0x${string}`] });
        const p = await client.readContract({ address: MORPHO, abi: morphoAbi, functionName: "position", args: [src.pos.market.id as `0x${string}`, address] });
        owed = (BigInt(p[1]) * (BigInt(tba) + 1n)) / (BigInt(tbs) + 1_000_000n) + 1n;
      } else {
        const m = AAVE_MARKETS[src.pos.id];
        const [, , vDebt] = await client.readContract({ address: m.dataProvider, abi: reserveTokensAbi, functionName: "getReserveTokensAddresses", args: [debt.address] });
        owed = await client.readContract({ address: vDebt, abi: erc20Abi, functionName: "balanceOf", args: [address] });
      }
      const s = await sizeDebtSwap(debt.address, FELIX.feUSD, owed, quoteOut, builder(mg));
      const rateWei = BigInt(Math.round(rate * 100)) * 10n ** 14n;
      const fee = await client.readContract({ address: FELIX.hintHelpers, abi: hintHelpersAbi, functionName: "predictOpenTroveUpfrontFee", args: [b.collIndex, s.maxBorrow, rateWei] });
      let idx = 0n;
      while (idx < 50n && (await client.readContract({ address: b.tm, abi: troveManagerAbi, functionName: "getTroveStatus", args: [troveId(address, idx)] })) !== 0) idx++;
      const p = { branch: b.collIndex, ownerIndex: idx, bold: s.maxBorrow, rate: rateWei, maxFee: (fee * 11n) / 10n + 1n };
      if (src.kind === "morpho") {
        const authed = await client.readContract({ address: MORPHO, abi: morphoAbi, functionName: "isAuthorized", args: [address, mg] });
        if (authed) skip("auth"); else await send("auth", { address: MORPHO, abi: morphoAbi, functionName: "setAuthorization", args: [mg, true] });
        await send("move", { address: mg, abi: migratorAbi, functionName: "morphoToFelix", args: [toParams(src.pos.market.params), p, s.swapData] });
        await send("revoke", { address: MORPHO, abi: morphoAbi, functionName: "setAuthorization", args: [mg, false] });
      } else {
        const m = AAVE_MARKETS[src.pos.id];
        const [aToken] = await client.readContract({ address: m.dataProvider, abi: reserveTokensAbi, functionName: "getReserveTokensAddresses", args: [coll.address] });
        const al = await client.readContract({ address: aToken, abi: erc20Abi, functionName: "allowance", args: [address, mg] });
        if (al > 10n ** 40n) skip("approve"); else await send("approve", { address: aToken, abi: erc20Abi, functionName: "approve", args: [mg, MAX] });
        await send("move", { address: mg, abi: migratorAbi, functionName: "aaveToFelix", args: [m.pool, debt.address, p, s.swapData] });
      }
    }, () => coll.usd, { batch: src.kind === "morpho" });
    if (ok) onDone();
  }

  return (
    <Sheet title="Move this loan into Felix" onClose={onClose} locked={tx.running}>
      {!tx.steps.length && coll && debt && (
        <>
          <div style={{ fontSize: 14, color: "var(--ink-2)" }}>Now: {debt.amount.toLocaleString(undefined, { maximumFractionDigits: 2 })} {debt.symbol} against {usd(coll.usd, true)} of {coll.symbol}{src.kind === "aave" ? ` on ${src.pos.name}` : " on Morpho"}</div>
          <label style={{ fontSize: 12, color: "var(--muted)", display: "flex", flexDirection: "column", gap: 4 }}>Your Felix interest rate
            <span style={{ display: "flex", gap: 8, alignItems: "center" }}><input type="range" min={0.5} max={15} step={0.5} value={rate} onChange={(e) => setRate(Number(e.target.value))} style={{ flex: 1 }} /><b className="num" style={{ color: "var(--ink)", minWidth: 50, textAlign: "right" }}>{rate}%</b></span>
          </label>
          <div className="num" style={{ display: "flex", justifyContent: "space-between", fontSize: 13, color: "var(--ink-2)" }}><span>Collateral ratio after</span><span>{(icr * 100).toFixed(0)}%</span></div>
          {cost.data != null && <div className="num" style={{ display: "flex", justifyContent: "space-between", fontSize: 13, color: "var(--ink-2)" }}><span>feUSD → {debt.symbol} swap cost now</span><span>{(cost.data * 100).toFixed(2)}%</span></div>}
          <Notice tone="warn">One transaction: the {debt.symbol} debt is flash-repaid, your {coll.symbol} goes into a new Felix trove you own, and just enough feUSD is borrowed and swapped to cover it. Felix redeems the lowest-rate troves first, so a very low rate can get part of your trove redeemed; the Felix card shows where you stand. Felix also charges a one-off upfront fee (about a week of interest).</Notice>
        </>
      )}
      <StepList steps={tx.steps} />
      {tx.error && <Notice tone="error">{tx.error}</Notice>}
      {tx.done && <Notice tone="ok">Done. Your loan is now a Felix {branch} trove at {rate}%.</Notice>}
      {tx.done ? <button onClick={onClose} className="btn btn-dark" style={{ minHeight: 50 }}>Close</button> : (
        <button onClick={go} disabled={!!blocked || tx.running} className="btn btn-dark" style={{ minHeight: 50, opacity: blocked || tx.running ? 0.55 : 1 }}>{tx.running ? "Confirm in your wallet…" : blocked ?? (tx.error ? "Try again" : `Move to Felix · ${plan.length} steps`)}</button>
      )}
    </Sheet>
  );
}
