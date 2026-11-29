"use client";
import { useEffect, useState } from "react";
import { useAccount, usePublicClient } from "wagmi";
import { useQuery } from "@tanstack/react-query";
import { formatUnits, maxUint256, type Address } from "viem";
import { AAVE_MARKETS, BORROW_TOKENS, erc20Abi, poolAbi, priceOf, type LenderPosition } from "@/lib/aave";
import type { Quote } from "@/lib/rates";
import { hyperEvm } from "@/lib/chains";
import { pct, usd } from "@/lib/format";
import { Notice, Sheet, StepList } from "./Sheet";
import { useSteps } from "./useSteps";
import WalletButton from "./WalletButton";

const BORROW_KEY: Record<string, string> = { USDC: "USDC", "USD₮0": "USDT0" };
const COLL_KEY = ["HYPE", "kHYPE", "BTC", "ETH"];

/** Finds a cheaper open lender for an existing loan, if there is one. */
export function useRefiOffer(p: LenderPosition, mids: Record<string, number>) {
  const debt = p.borrowed.length === 1 ? p.borrowed[0] : null;
  const coll = [...p.supplied].filter((s) => s.collateral && COLL_KEY.includes(s.symbol)).sort((a, b) => b.amount * priceOf(b.symbol, mids) - a.amount * priceOf(a.symbol, mids))[0];
  const bKey = debt ? BORROW_KEY[debt.symbol] : undefined;
  const q = useQuery({
    queryKey: ["refi", p.id, coll?.symbol, bKey],
    enabled: !!(debt && coll && bKey),
    queryFn: async () => ((await (await fetch(`/api/rates?collateral=${coll!.symbol}&borrow=${bKey}`)).json()) as { quotes: Quote[] }).quotes,
    staleTime: 120_000
  });
  if (!debt || !coll || !bKey || !q.data) return null;
  const mine = q.data.find((x) => x.lender.id === p.id);
  const best = q.data.filter((x) => x.direct && x.open !== false && x.lender.id !== p.id && x.lender.id in AAVE_MARKETS).sort((a, b) => a.borrowApy - b.borrowApy)[0];
  if (!mine || !best || mine.borrowApy - best.borrowApy < 0.25) return null;
  // The new lender must accept this loan size against this collateral.
  const collUsd = coll.amount * priceOf(coll.symbol, mids);
  if (!collUsd || debt.amount / collUsd > best.maxLtv * 0.95) return null;
  return { debt, coll, bKey, from: mine, to: best, savingPerYear: (debt.amount * (mine.borrowApy - best.borrowApy)) / 100 };
}

export function RefiBanner({ offer, onOpen }: { offer: NonNullable<ReturnType<typeof useRefiOffer>>; onOpen: () => void }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 10, background: "var(--banner-bg)", borderRadius: 14, padding: "10px 12px" }}>
      <div style={{ flexGrow: 1, fontSize: 13, lineHeight: 1.45 }}>
        <b>Save ~{usd(offer.savingPerYear)}/yr</b> by moving to {offer.to.lender.name}: <span className="num">{pct(offer.from.borrowApy / 100, 2)} → {pct(offer.to.borrowApy / 100, 2)}</span>
      </div>
      <button onClick={onOpen} className="btn btn-dark" style={{ minHeight: 40, padding: "0 14px", fontSize: 13 }}>Move</button>
    </div>
  );
}

/**
 * Moves a loan without a flash loan: repay on the old lender with wallet funds, withdraw the collateral,
 * supply it to the new lender and borrow the same amount back. The wallet ends where it started.
 */
export function RefiSheet({ position: p, offer, onClose, onDone }: { position: LenderPosition; offer: NonNullable<ReturnType<typeof useRefiOffer>>; onClose: () => void; onDone: () => void }) {
  const { address } = useAccount();
  const client = usePublicClient({ chainId: hyperEvm.id });
  const tx = useSteps(undefined, "refinance");
  const from = AAVE_MARKETS[p.id], to = AAVE_MARKETS[offer.to.lender.id];
  const debtTok = BORROW_TOKENS[offer.bKey];
  const [bal, setBal] = useState<number | null>(null);
  useEffect(() => {
    if (!address || !client) return;
    client.readContract({ address: debtTok.address, abi: erc20Abi, functionName: "balanceOf", args: [address] }).then((b) => setBal(Number(formatUnits(b, debtTok.decimals)))).catch(() => {});
  }, [address, client, debtTok, tx.done]);
  const need = offer.debt.amount * 1.002;
  const short = bal != null && bal < need;

  async function go() {
    if (!address) return;
    const collAddr = offer.coll.address as Address;
    await tx.run([
      { key: "a1", label: `Approve ${debtTok.symbol} for ${from.name}` },
      { key: "repay", label: `Repay ${offer.debt.amount.toLocaleString(undefined, { maximumFractionDigits: 2 })} ${debtTok.symbol} on ${from.name}` },
      { key: "withdraw", label: `Withdraw ${offer.coll.symbol} from ${from.name}` },
      { key: "a2", label: `Approve ${offer.coll.symbol} for ${to.name}` },
      { key: "supply", label: `Supply ${offer.coll.symbol} to ${to.name}` },
      { key: "borrow", label: `Borrow ${debtTok.symbol} on ${to.name}` }
    ], async ({ send, skip, client }) => {
      const debtWei = await client.readContract({ address: debtTok.address, abi: erc20Abi, functionName: "balanceOf", args: [address] });
      const approveAmt = (BigInt(Math.ceil(offer.debt.amount * 1.002 * 10 ** debtTok.decimals)));
      if (debtWei < approveAmt) throw new Error(`You need about ${need.toFixed(2)} ${debtTok.symbol} in your wallet to repay first.`);
      const al = await client.readContract({ address: debtTok.address, abi: erc20Abi, functionName: "allowance", args: [address, from.pool] });
      if (al >= approveAmt) skip("a1"); else await send("a1", { address: debtTok.address, abi: erc20Abi, functionName: "approve", args: [from.pool, approveAmt] });
      const before = await client.readContract({ address: debtTok.address, abi: erc20Abi, functionName: "balanceOf", args: [address] });
      await send("repay", { address: from.pool, abi: poolAbi, functionName: "repay", args: [debtTok.address, maxUint256, 2n, address] });
      const after = await client.readContract({ address: debtTok.address, abi: erc20Abi, functionName: "balanceOf", args: [address] });
      const repaid = before - after;
      const c0 = await client.readContract({ address: collAddr, abi: erc20Abi, functionName: "balanceOf", args: [address] });
      await send("withdraw", { address: from.pool, abi: poolAbi, functionName: "withdraw", args: [collAddr, maxUint256, address] });
      const c1 = await client.readContract({ address: collAddr, abi: erc20Abi, functionName: "balanceOf", args: [address] });
      const moved = c1 - c0;
      const al2 = await client.readContract({ address: collAddr, abi: erc20Abi, functionName: "allowance", args: [address, to.pool] });
      if (al2 >= moved) skip("a2"); else await send("a2", { address: collAddr, abi: erc20Abi, functionName: "approve", args: [to.pool, moved] });
      await send("supply", { address: to.pool, abi: poolAbi, functionName: "supply", args: [collAddr, moved, address, 0] });
      await send("borrow", { address: to.pool, abi: poolAbi, functionName: "borrow", args: [debtTok.address, repaid, 2n, 0, address] });
    });
  }

  return (
    <Sheet title={`Move loan to ${to.name}`} onClose={onClose} locked={tx.running}>
      {!tx.steps.length && (
        <>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
            <div style={{ background: "var(--surface-2)", borderRadius: 14, padding: "10px 12px" }}><div style={{ fontSize: 12, color: "var(--muted)" }}>{from.name} now</div><div className="num" style={{ fontWeight: 600 }}>{pct(offer.from.borrowApy / 100, 2)}</div></div>
            <div style={{ background: "var(--ok-bg)", borderRadius: 14, padding: "10px 12px" }}><div style={{ fontSize: 12, color: "var(--ok-fg)" }}>{to.name}</div><div className="num" style={{ fontWeight: 600, color: "var(--ok-fg)" }}>{pct(offer.to.borrowApy / 100, 2)}</div></div>
          </div>
          <div style={{ fontSize: 14, lineHeight: 1.55, color: "var(--ink-2)" }}>
            Moves {offer.coll.amount.toLocaleString(undefined, { maximumFractionDigits: 4 })} {offer.coll.symbol} and {offer.debt.amount.toLocaleString(undefined, { maximumFractionDigits: 2 })} {debtTok.symbol} of debt. Estimated saving <b>{usd(offer.savingPerYear)} a year</b>.
          </div>
          {offer.to.lender.id === "hypurrfi" && <Notice tone="warn">HypurrFi is moving its pooled markets to Euler and has frozen most of them. This market is still open, but check HypurrFi's announcements before moving a large loan.</Notice>}
          {bal == null ? <div style={{ display: "flex", justifyContent: "center" }}><WalletButton /></div> : <Notice tone={short ? "warn" : "ok"}>
            {short
              ? `To move, your wallet needs about ${need.toFixed(2)} ${debtTok.symbol} for a moment (you have ${bal?.toFixed(2)}). It repays the old loan and is borrowed straight back on ${to.name}. You can swap for it on the Swap page.`
              : `Your wallet has enough ${debtTok.symbol} to repay first. It is borrowed straight back on ${to.name}, so you end with the same balance.`}
          </Notice>}
        </>
      )}
      <StepList steps={tx.steps} />
      {tx.error && <Notice tone="error">{tx.error}{tx.steps.some((s) => s.key === "repay" && s.state === "done") && !tx.done ? ` Your loan on ${from.name} is repaid; finish the remaining steps or manage it from the Dashboard.` : ""}</Notice>}
      {tx.done && <Notice tone="ok">Moved. Your loan now lives on {to.name}.</Notice>}
      {tx.done ? <button onClick={() => { onDone(); onClose(); }} className="btn btn-dark" style={{ minHeight: 50 }}>Close</button> : (
        <button onClick={go} disabled={short || tx.running || bal == null} className="btn btn-dark" style={{ minHeight: 50, opacity: short || tx.running ? 0.55 : 1 }}>{tx.running ? "Confirm in your wallet…" : tx.error ? "Try again" : "Start · 6 steps"}</button>
      )}
      <p style={{ margin: 0, fontSize: 12, color: "var(--muted)", lineHeight: 1.5 }}>Between repaying and borrowing again your collateral is unlocked, so the loan briefly has no liquidation risk. Rates can change after you move.</p>
    </Sheet>
  );
}
