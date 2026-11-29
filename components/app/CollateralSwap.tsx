"use client";
import { useMemo, useState } from "react";
import { useAccount } from "wagmi";
import { formatUnits, parseUnits, type Address } from "viem";
import { AAVE_MARKETS, COLLATERAL_TOKENS, dataProviderAbi, erc20Abi, poolAbi, priceOf, type LenderPosition } from "@/lib/aave";
import { Notice, Sheet, StepList } from "./Sheet";
import { useSteps } from "./useSteps";

const MAX_ROUNDS = 4;
const KEEP_HF = 1.3; // never let a round take health below this
// Collateral the lender holds (WHYPE for HYPE), keyed by token address.
const TOKENS = Object.entries(COLLATERAL_TOKENS).map(([key, t]) => ({ key, ...t }));

async function swapTx(tokenIn: Address, tokenOut: Address, amountIn: bigint, sender: Address) {
  const q = await fetch(`/api/swap/quote?tokenIn=${tokenIn}&tokenOut=${tokenOut}&amountIn=${amountIn}`).then((r) => r.json());
  if (!q.routeSummary) throw new Error(q.error ?? "No swap route");
  const b = await fetch("/api/swap/build", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ routeSummary: q.routeSummary, sender, slippageBps: 50 }) }).then((r) => r.json());
  if (!b.data) throw new Error(b.error ?? "Could not build swap");
  return b as { to: Address; data: `0x${string}`; value: string };
}

/**
 * Swap one collateral for another on HyperLend/HypurrFi without repaying the loan: withdraw a slice that keeps
 * health above 1.3, swap it through KyberSwap, supply the new token, and repeat until the amount is moved.
 */
export default function CollateralSwap({ position: p, mids, onClose, onDone }: { position: LenderPosition; mids: Record<string, number>; onClose: () => void; onDone: () => void }) {
  const m = AAVE_MARKETS[p.id];
  const { address } = useAccount();
  const tx = useSteps(undefined, "borrow");
  const fromList = p.supplied.filter((s) => s.collateral && TOKENS.some((t) => t.address.toLowerCase() === s.address.toLowerCase()));
  const [fromAddr, setFromAddr] = useState<Address | undefined>(fromList[0]?.address);
  const from = fromList.find((s) => s.address === fromAddr);
  const toList = TOKENS.filter((t) => t.address.toLowerCase() !== fromAddr?.toLowerCase());
  const [toKey, setToKey] = useState(toList.find((t) => t.key === "kHYPE")?.key ?? toList[0]?.key);
  const to = TOKENS.find((t) => t.key === toKey);
  const [amount, setAmount] = useState("");
  const qty = Number(amount) || 0;
  const usdVal = from ? qty * priceOf(from.symbol === "WHYPE" ? "HYPE" : from.symbol, mids) : 0;
  const blocked = !from || !to ? "No collateral to swap" : qty <= 0 ? "Enter an amount" : qty > from.amount + 1e-9 ? "More than you supplied" : null;

  const plan = useMemo(() => Array.from({ length: MAX_ROUNDS }, (_, i) => [
    { key: `w${i}`, label: `Round ${i + 1}: withdraw ${from?.symbol ?? ""}` },
    { key: `a${i}`, label: `Round ${i + 1}: approve swap` },
    { key: `s${i}`, label: `Round ${i + 1}: swap to ${to?.symbol ?? ""}` },
    { key: `pa${i}`, label: `Round ${i + 1}: approve ${to?.symbol ?? ""}` },
    { key: `p${i}`, label: `Round ${i + 1}: supply ${to?.symbol ?? ""}` }
  ]).flat(), [from, to]);

  async function go() {
    if (!address || !from || !to) return;
    const ok = await tx.run(plan, async ({ client, send, sendRaw, skip }) => {
      const cfg = await client.readContract({ address: m.dataProvider, abi: dataProviderAbi, functionName: "getReserveConfigurationData", args: [from.address] });
      const ltFrom = Number(cfg[2]) / 1e4;
      let left = parseUnits(qty.toFixed(Math.min(8, from.decimals)), from.decimals);
      const px = usdVal / qty; // USD per unit of the old collateral
      for (let i = 0; i < MAX_ROUNDS; i++) {
        if (left <= 0n) { for (const k of ["w", "a", "s", "pa", "p"]) skip(`${k}${i}`); continue; }
        // Room: collateral×LT must stay ≥ debt × KEEP_HF after removing this slice (in USD, 8-decimal base units).
        const acct = await client.readContract({ address: m.pool, abi: poolAbi, functionName: "getUserAccountData", args: [address] });
        const collUsd = Number(acct[0]) / 1e8, debtUsd = Number(acct[1]) / 1e8, lt = Number(acct[3]) / 1e4;
        const roomUsd = debtUsd > 0 ? Math.max(0, (collUsd * lt - debtUsd * KEEP_HF) / ltFrom) * 0.95 : Infinity;
        if (roomUsd < 1) throw new Error(`Health is too close to ${KEEP_HF} to move more. Add collateral or repay a little, then run it again; what moved so far stays supplied.`);
        const maxUnits = roomUsd === Infinity ? left : parseUnits((roomUsd / px).toFixed(Math.min(8, from.decimals)), from.decimals);
        const slice = left < maxUnits ? left : maxUnits;
        const before = await client.readContract({ address: from.address, abi: erc20Abi, functionName: "balanceOf", args: [address] });
        await send(`w${i}`, { address: m.pool, abi: poolAbi, functionName: "withdraw", args: [from.address, slice, address] });
        const got = (await client.readContract({ address: from.address, abi: erc20Abi, functionName: "balanceOf", args: [address] })) - before;
        const sw = await swapTx(from.address, to.address, got, address);
        const al = await client.readContract({ address: from.address, abi: erc20Abi, functionName: "allowance", args: [address, sw.to] });
        if (al >= got) skip(`a${i}`); else await send(`a${i}`, { address: from.address, abi: erc20Abi, functionName: "approve", args: [sw.to, got] });
        const toBefore = await client.readContract({ address: to.address, abi: erc20Abi, functionName: "balanceOf", args: [address] });
        await sendRaw(`s${i}`, { to: sw.to, data: sw.data, value: BigInt(sw.value || "0") });
        const out = (await client.readContract({ address: to.address, abi: erc20Abi, functionName: "balanceOf", args: [address] })) - toBefore;
        const al2 = await client.readContract({ address: to.address, abi: erc20Abi, functionName: "allowance", args: [address, m.pool] });
        if (al2 >= out) skip(`pa${i}`); else await send(`pa${i}`, { address: to.address, abi: erc20Abi, functionName: "approve", args: [m.pool, out] });
        await send(`p${i}`, { address: m.pool, abi: poolAbi, functionName: "supply", args: [to.address, out, address, 0] });
        left -= slice;
      }
      if (left > 0n) throw new Error(`Moved part of it; ${formatUnits(left, from.decimals)} ${from.symbol} is still supplied. Run it again to continue.`);
    }, () => usdVal);
    if (ok) onDone();
  }

  const sel: React.CSSProperties = { minHeight: 44, borderRadius: 12, border: "1px solid var(--line-2)", padding: "0 10px", fontSize: 15, background: "var(--surface)", color: "var(--ink)", flexGrow: 1 };
  return (
    <Sheet title={`Swap collateral on ${m.name}`} onClose={onClose} locked={tx.running}>
      {!tx.steps.length && (
        <>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <select aria-label="From" value={fromAddr} onChange={(e) => { setFromAddr(e.target.value as Address); setAmount(""); }} style={sel}>{fromList.map((s) => <option key={s.address} value={s.address}>{s.symbol}</option>)}</select>
            <span aria-hidden>→</span>
            <select aria-label="To" value={toKey} onChange={(e) => setToKey(e.target.value)} style={sel}>{toList.map((t) => <option key={t.key} value={t.key}>{t.symbol}</option>)}</select>
          </div>
          <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, color: "var(--muted)" }}>
            <span>Supplied {from ? from.amount.toLocaleString(undefined, { maximumFractionDigits: 6 }) : 0} {from?.symbol}</span>
            <button onClick={() => from && setAmount(String(from.amount))} style={{ border: 0, background: "transparent", color: "var(--aqua-deep)", fontWeight: 600, cursor: "pointer", minHeight: 32 }}>All</button>
          </div>
          <input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^0-9.]/g, ""))} placeholder="0.0" aria-label="Amount"
            className="num" style={{ width: "100%", minHeight: 52, fontSize: 22, borderRadius: 14, border: "1px solid var(--line-2)", padding: "0 14px", background: "var(--surface)", color: "var(--ink)" }} />
          <Notice tone="warn">Your loan stays open. Amphora moves it in slices that keep health above {KEEP_HF}, so a large swap can take up to {MAX_ROUNDS} rounds of signatures. {to?.symbol} may have a different max LTV on {m.name}; swap fees and 0.5% slippage apply per round.</Notice>
        </>
      )}
      <StepList steps={tx.steps.filter((s) => s.state !== "skip" || !/^Round [2-9]/.test(s.label))} />
      {tx.error && <Notice tone="error">{tx.error}</Notice>}
      {tx.done && <Notice tone="ok">Collateral swapped. Your loan is unchanged.</Notice>}
      {tx.done ? <button onClick={onClose} className="btn btn-dark" style={{ minHeight: 50 }}>Close</button> : (
        <button onClick={go} disabled={!!blocked || tx.running} className="btn btn-dark" style={{ minHeight: 50, opacity: blocked || tx.running ? 0.55 : 1 }}>{tx.running ? "Confirm in your wallet…" : blocked ?? (tx.error ? "Try again" : "Swap collateral")}</button>
      )}
    </Sheet>
  );
}
