"use client";
import { useMemo, useState } from "react";
import { useAccount, usePublicClient } from "wagmi";
import { useQuery } from "@tanstack/react-query";
import { formatUnits, parseUnits } from "viem";
import { AAVE_MARKETS, BORROW_TOKENS, COLLATERAL_TOKENS, erc20Abi, reserveTokensAbi, wethAbi } from "@/lib/aave";
import { MORPHO, RATE_ORDER, delegationAbi, morphoAbi, rateOrderAbi, toParams, type MorphoMarket } from "@/lib/morpho";
import { pct } from "@/lib/format";
import { Notice, Sheet, StepList } from "./Sheet";
import { useSteps } from "./useSteps";

type Venue = { id: string; label: string; apy: number; kind: "aave" | "morpho"; market?: MorphoMarket; maxLtv: number };

/**
 * Borrow limit order: "borrow this much against this collateral on this lender once its rate is at or under X%".
 * Amphora's keeper fills it; the contract checks the rate after the borrow and a safety margin. The collateral stays in
 * the wallet until the fill.
 */
export default function RateOrder({ collateral, borrow, collateralAmount, borrowAmount, venues, onClose }: { collateral: string; borrow: string; collateralAmount: number; borrowAmount: number; venues: Venue[]; onClose: () => void }) {
  const { address } = useAccount();
  const client = usePublicClient();
  const tx = useSteps(undefined, "borrow");
  const col = COLLATERAL_TOKENS[collateral], bor = BORROW_TOKENS[borrow];
  const ltv = useMemo(() => (venues.length ? 1 : 0), [venues]);
  const [vid, setVid] = useState(venues[0]?.id ?? "");
  const v = venues.find((x) => x.id === vid) ?? venues[0];
  const [target, setTarget] = useState(Math.max(0.5, Math.floor(((v?.apy ?? 5) - 1) * 4) / 4));
  const [days, setDays] = useState(14);
  const mine = useQuery({
    queryKey: ["rate-orders", address],
    enabled: !!RATE_ORDER && !!client && !!address,
    queryFn: async () => {
      const ro = RATE_ORDER as `0x${string}`;
      const n = Number(await client!.readContract({ address: ro, abi: rateOrderAbi, functionName: "count" }));
      const out: { id: number; borrow: string; cap: number; expiry: number }[] = [];
      for (let i = n - 1; i >= Math.max(0, n - 300); i--) {
        const o = await client!.readContract({ address: ro, abi: rateOrderAbi, functionName: "orders", args: [BigInt(i)] });
        if (o[0].toLowerCase() === address!.toLowerCase() && o[2]) out.push({ id: i, borrow: `${formatUnits(o[8], o[6].toLowerCase() === bor?.address.toLowerCase() ? bor.decimals : 6)} ${borrow}`, cap: Number(o[9]) / 1e16, expiry: Number(o[3]) * 1000 });
      }
      return out;
    }
  });

  if (!col || !bor || !v) return <Sheet title="Rate order" onClose={onClose}><Notice tone="warn">No lender Amphora can borrow from directly for this pair.</Notice></Sheet>;
  const plan = [
    ...(col.native ? [{ key: "wrap", label: "Wrap HYPE to WHYPE (it stays in your wallet)" }] : []),
    { key: "approve", label: `Let the order take ${collateralAmount} ${col.symbol} when it fills` },
    { key: "perm", label: v.kind === "morpho" ? "Let the order borrow for you on Morpho" : `Let the order borrow ${borrowAmount.toLocaleString()} ${bor.symbol} for you on ${v.label}` },
    { key: "place", label: `Place: borrow at ${target}% or less, for ${days} days` }
  ];
  async function go() {
    if (!address || !RATE_ORDER) return;
    const ro = RATE_ORDER as `0x${string}`;
    const colWei = parseUnits(collateralAmount.toFixed(Math.min(8, col.decimals)), col.decimals);
    const borWei = parseUnits((Math.floor(borrowAmount * 100) / 100).toFixed(2), bor.decimals);
    const capWad = BigInt(Math.round(target * 100)) * 10n ** 14n;
    const expiry = BigInt(Math.floor(Date.now() / 1000) + days * 86400);
    await tx.run(plan, async ({ client: c, send, skip }) => {
      const have = await c.readContract({ address: col.address, abi: erc20Abi, functionName: "balanceOf", args: [address] });
      if (col.native) { if (have >= colWei) skip("wrap"); else await send("wrap", { address: col.address, abi: wethAbi, functionName: "deposit", value: colWei - have }); }
      else if (have < colWei) throw new Error(`Not enough ${col.symbol}: you have ${formatUnits(have, col.decimals)}.`);
      const al = await c.readContract({ address: col.address, abi: erc20Abi, functionName: "allowance", args: [address, ro] });
      if (al >= colWei) skip("approve"); else await send("approve", { address: col.address, abi: erc20Abi, functionName: "approve", args: [ro, colWei] });
      if (v.kind === "morpho") {
        const authed = await c.readContract({ address: MORPHO, abi: morphoAbi, functionName: "isAuthorized", args: [address, ro] });
        if (authed) skip("perm"); else await send("perm", { address: MORPHO, abi: morphoAbi, functionName: "setAuthorization", args: [ro, true] });
        await send("place", { address: ro, abi: rateOrderAbi, functionName: "placeMorpho", args: [toParams(v.market!.params), colWei, borWei, capWad, expiry] });
      } else {
        const m = AAVE_MARKETS[v.id];
        const [, , vD] = await c.readContract({ address: m.dataProvider, abi: reserveTokensAbi, functionName: "getReserveTokensAddresses", args: [bor.address] });
        await send("perm", { address: vD, abi: delegationAbi, functionName: "approveDelegation", args: [ro, borWei] });
        await send("place", { address: ro, abi: rateOrderAbi, functionName: "placeAave", args: [m.pool, col.address, bor.address, colWei, borWei, capWad, expiry] });
      }
    }, () => borrowAmount, { batch: true });
    mine.refetch();
  }
  async function cancel(id: number) {
    await tx.run([{ key: "c", label: `Cancel order #${id}` }], async ({ send }) => { await send("c", { address: RATE_ORDER as `0x${string}`, abi: rateOrderAbi, functionName: "cancel", args: [BigInt(id)] }); });
    mine.refetch();
  }

  return (
    <Sheet title="Borrow when the rate drops" onClose={onClose} locked={tx.running}>
      {!tx.steps.length && (
        <>
          <div style={{ fontSize: 14, color: "var(--ink-2)" }}>Borrow {borrowAmount.toLocaleString()} {bor.symbol} against {collateralAmount} {col.symbol} as soon as the lender&apos;s rate is at or under your target.</div>
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            {venues.map((x) => (
              <button key={x.id} onClick={() => setVid(x.id)} aria-pressed={v.id === x.id} style={{ display: "flex", justifyContent: "space-between", border: 0, cursor: "pointer", borderRadius: 12, padding: "9px 12px", background: v.id === x.id ? "var(--ok-bg)" : "var(--surface-2)", color: "var(--ink)", fontWeight: 600 }}><span>{x.label}</span><span className="num">now {pct(x.apy / 100, 2)}</span></button>
            ))}
          </div>
          <label style={{ fontSize: 12, color: "var(--muted)", display: "flex", flexDirection: "column", gap: 4 }}>Borrow when the rate is at most
            <span style={{ display: "flex", gap: 8, alignItems: "center" }}><input type="range" min={0.25} max={Math.max(1, Math.ceil(v.apy))} step={0.25} value={target} onChange={(e) => setTarget(Number(e.target.value))} style={{ flex: 1 }} /><b className="num" style={{ color: "var(--ink)", minWidth: 60, textAlign: "right" }}>{target}%</b></span></label>
          <div style={{ display: "flex", gap: 6 }}>{[3, 7, 14, 30].map((d) => <button key={d} onClick={() => setDays(d)} aria-pressed={days === d} className={days === d ? "btn btn-dark" : "btn btn-ghost"} style={{ minHeight: 36, flex: 1, fontSize: 13 }}>{d} days</button>)}</div>
          <Notice tone="warn">Keep the {col.symbol} in your wallet until it fills. The contract borrows exactly this amount, only if the rate after your borrow is at or under {target}% and the loan keeps a safety margin (health ≥ 1.25 or under 90% of Morpho&apos;s line). Checked every 30 minutes. Cancel any time.</Notice>
          {ltv >= 0 && <button onClick={go} disabled={!RATE_ORDER || tx.running || collateralAmount <= 0} className="btn btn-dark" style={{ minHeight: 50 }}>{!RATE_ORDER ? "Not live yet" : `Place order · ${plan.length} steps`}</button>}
        </>
      )}
      <StepList steps={tx.steps} />
      {tx.error && <Notice tone="error">{tx.error}</Notice>}
      {tx.done && <Notice tone="ok">Order saved. It fills on its own when the rate allows.</Notice>}
      {!!mine.data?.length && (
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <div className="label">Your open orders</div>
          {mine.data.map((o) => <div key={o.id} className="num" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: 13, background: "var(--surface-2)", borderRadius: 10, padding: "6px 10px" }}><span>#{o.id} · {o.borrow} at ≤ {o.cap.toFixed(2)}% · until {new Date(o.expiry).toLocaleDateString()}</span><button onClick={() => cancel(o.id)} className="btn btn-ghost" style={{ minHeight: 32, fontSize: 12 }}>Cancel</button></div>)}
        </div>
      )}
    </Sheet>
  );
}
