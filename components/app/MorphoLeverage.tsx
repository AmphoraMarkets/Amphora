"use client";
import { useMemo, useState } from "react";
import { useAccount, useBalance, usePublicClient } from "wagmi";
import { useQuery } from "@tanstack/react-query";
import { formatUnits, parseUnits, type Address } from "viem";
import { erc20Abi, wethAbi } from "@/lib/aave";
import { hyperEvm } from "@/lib/chains";
import { MORPHO, MORPHO_SWAP, morphoAbi, morphoSwapAbi, toParams, type MorphoMarket, type MorphoPosition } from "@/lib/morpho";
import { pct, usd } from "@/lib/format";
import { Notice, Sheet, StepList } from "./Sheet";
import { useSteps } from "./useSteps";
import WalletButton from "./WalletButton";

const WHYPE = "0x5555555555555555555555555555555555555555";
const SAFETY = 0.12; // keep the position at least 12 LTV points below Morpho's liquidation line

async function route(tokenIn: string, tokenOut: string, amountIn: bigint, sender: string) {
  const q = await fetch(`/api/swap/quote?tokenIn=${tokenIn}&tokenOut=${tokenOut}&amountIn=${amountIn}`).then((r) => r.json());
  if (!q.routeSummary) throw new Error(q.error ?? "No swap route");
  const b = await fetch("/api/swap/build", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ routeSummary: q.routeSummary, sender, slippageBps: 50 }) }).then((r) => r.json());
  if (!b.data) throw new Error(b.error ?? "Could not build swap");
  return b as { data: `0x${string}`; amountOut: string };
}

/** Lever a HYPE-family position on Morpho in one transaction: deposit, flash-borrow, swap, supply, borrow. */
export default function MorphoLeverage() {
  const { address, isConnected } = useAccount();
  const client = usePublicClient({ chainId: hyperEvm.id });
  const tx = useSteps(undefined, "leverage");
  const mk = useQuery({ queryKey: ["morpho-markets"], queryFn: async () => ((await (await fetch("/api/morpho")).json()) as { markets?: MorphoMarket[] }).markets ?? [], staleTime: 60_000 });
  const markets = useMemo(() => (mk.data ?? []).filter((m) => /HYPE/i.test(m.collateral.symbol) && /USD/.test(m.loan.symbol) && m.liquidityUsd > 100_000).sort((a, b) => b.liquidityUsd - a.liquidityUsd).slice(0, 6), [mk.data]);
  const [mid, setMid] = useState<string | null>(null);
  const m = markets.find((x) => x.id === mid) ?? markets[0];
  const isHype = m?.collateral.address.toLowerCase() === WHYPE;
  const [amount, setAmount] = useState("");
  const [lev, setLev] = useState(2);
  const native = useBalance({ address, chainId: hyperEvm.id, query: { enabled: !!address } });
  const tok = useQuery({ queryKey: ["bal", m?.collateral.address, address, tx.done], enabled: !!address && !!client && !!m, queryFn: () => client!.readContract({ address: m!.collateral.address, abi: erc20Abi, functionName: "balanceOf", args: [address!] }) });
  const have = (Number(formatUnits(tok.data ?? 0n, 18))) + (isHype ? Math.max(0, Number(formatUnits(native.data?.value ?? 0n, 18)) - 0.05) : 0);
  const qty = Number(amount) || 0;
  const maxLev = m ? 1 / (1 - (m.lltv - SAFETY)) : 1;
  const L = Math.min(lev, maxLev);
  const debtUsd = m ? qty * m.collateral.priceUsd * (L - 1) : 0;
  const ltv = (L - 1) / L;
  const hf = m && ltv > 0 ? m.lltv / ltv : Infinity;
  const blocked = !MORPHO_SWAP ? "Not live yet" : !m ? "Loading markets…" : qty <= 0 ? "Enter an amount" : qty > have ? `Not enough ${isHype ? "HYPE" : m.collateral.symbol}` : debtUsd < 10 ? "Too small" : debtUsd > m.liquidityUsd * 0.9 ? "Not enough liquidity in this market" : null;
  const plan = [
    ...(isHype ? [{ key: "wrap", label: "Wrap HYPE" }] : []),
    { key: "approve", label: `Approve ${m?.collateral.symbol ?? ""} for the helper` },
    { key: "auth", label: "Allow the helper on Morpho" },
    { key: "lev", label: `Lever to ${L.toFixed(2)}x in one transaction` },
    { key: "revoke", label: "Remove the helper's permission" }
  ];

  async function go() {
    if (!address || !m || !MORPHO_SWAP) return;
    const helper = MORPHO_SWAP;
    await tx.run(plan, async ({ client, send, skip }) => {
      const wei = parseUnits(qty.toFixed(8), 18);
      const borrowWei = parseUnits((debtUsd / m.loan.priceUsd).toFixed(Math.min(6, m.loan.decimals)), m.loan.decimals);
      if (isHype) {
        const have = await client.readContract({ address: m.collateral.address, abi: erc20Abi, functionName: "balanceOf", args: [address] });
        if (have >= wei) skip("wrap"); else await send("wrap", { address: WHYPE as Address, abi: wethAbi, functionName: "deposit", value: wei - have });
      }
      const al = await client.readContract({ address: m.collateral.address, abi: erc20Abi, functionName: "allowance", args: [address, helper] });
      if (al >= wei) skip("approve"); else await send("approve", { address: m.collateral.address, abi: erc20Abi, functionName: "approve", args: [helper, wei] });
      const r = await route(m.loan.address, m.collateral.address, borrowWei, helper);
      const authed = await client.readContract({ address: MORPHO, abi: morphoAbi, functionName: "isAuthorized", args: [address, helper] });
      if (authed) skip("auth"); else await send("auth", { address: MORPHO, abi: morphoAbi, functionName: "setAuthorization", args: [helper, true] });
      await send("lev", { address: helper, abi: morphoSwapAbi, functionName: "leverage", args: [toParams(m.params), wei, borrowWei, r.data, (BigInt(r.amountOut) * 995n) / 1000n] });
      await send("revoke", { address: MORPHO, abi: morphoAbi, functionName: "setAuthorization", args: [helper, false] });
    }, () => debtUsd, { batch: true });
  }

  if (!MORPHO_SWAP) return null;
  return (
    <div className="card" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div>
        <div className="label">Morpho · one transaction</div>
        <div style={{ fontSize: 20, fontWeight: 600, marginTop: 4 }}>Leverage HYPE</div>
        <div style={{ fontSize: 13, color: "var(--muted)" }}>Deposit once; a Morpho flash loan buys the extra collateral and opens the loan in a single signature.</div>
      </div>
      {!tx.steps.length && (
        <>
          <select aria-label="Market" value={m?.id ?? ""} onChange={(e) => setMid(e.target.value)} style={{ minHeight: 44, borderRadius: 12, border: "1px solid var(--line-2)", padding: "0 10px", fontSize: 15, background: "var(--surface)", color: "var(--ink)" }}>
            {markets.map((x) => <option key={x.id} value={x.id}>{x.collateral.symbol}/{x.loan.symbol} · {pct(x.borrowApy / 100, 2)} · liq. {pct(x.lltv, 0)}</option>)}
          </select>
          <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
            <input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^0-9.]/g, ""))} placeholder="0.0" aria-label="Deposit" className="num" style={{ flexGrow: 1, minWidth: 0, minHeight: 50, fontSize: 22, borderRadius: 14, border: "1px solid var(--line-2)", padding: "0 14px", background: "var(--surface)", color: "var(--ink)" }} />
            <button onClick={() => setAmount(Math.max(0, have).toFixed(4))} className="btn btn-ghost" style={{ minHeight: 44, padding: "0 12px" }}>Max</button>
          </div>
          <div className="num" style={{ fontSize: 12, color: "var(--muted)" }}>Wallet {have.toLocaleString(undefined, { maximumFractionDigits: 4 })} {isHype ? "HYPE" : m?.collateral.symbol}</div>
          <label style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            <span style={{ display: "flex", justifyContent: "space-between", fontSize: 14 }}><span>Leverage</span><b className="num">{L.toFixed(2)}x</b></span>
            <input type="range" min={1.2} max={Math.max(1.2, Math.floor(maxLev * 10) / 10)} step={0.1} value={Math.min(lev, maxLev)} onChange={(e) => setLev(Number(e.target.value))} aria-label="Leverage" style={{ width: "100%", minHeight: 32, accentColor: "var(--navy)" }} />
          </label>
          <div className="num" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6, fontSize: 13, color: "var(--ink-2)" }}>
            <span>Exposure {qty ? (qty * L).toFixed(3) : "0"} {m?.collateral.symbol}</span><span style={{ textAlign: "right" }}>Debt {usd(debtUsd)}</span>
            <span>LTV {pct(ltv, 0)} of {pct(m?.lltv ?? 0, 0)}</span><span style={{ textAlign: "right" }}>Health {Number.isFinite(hf) ? hf.toFixed(2) : "∞"}</span>
          </div>
          <Notice tone="warn">Leverage multiplies losses too: at {L.toFixed(2)}x, a {m ? Math.round((1 - ltv / m.lltv) * 100) : 0}% drop in {m?.collateral.symbol} against the dollar gets you liquidated. You allow Amphora&apos;s unaudited helper contract on Morpho for this one transaction; the last step removes it.</Notice>
        </>
      )}
      <StepList steps={tx.steps} />
      {tx.error && <Notice tone="error">{tx.error}</Notice>}
      {tx.done && <Notice tone="ok">Done. Your leveraged position is on the Dashboard; close it there in one go.</Notice>}
      {!isConnected ? <div style={{ display: "flex", justifyContent: "center" }}><WalletButton /></div> : tx.done ? <button onClick={() => { tx.reset(); setAmount(""); }} className="btn btn-dark" style={{ minHeight: 50 }}>New position</button> : (
        <button onClick={go} disabled={!!blocked || tx.running} className="btn btn-dark" style={{ minHeight: 50, opacity: blocked || tx.running ? 0.55 : 1 }}>{tx.running ? "Confirm in your wallet…" : blocked ?? (tx.error ? "Try again" : `Lever up · ${plan.length} steps`)}</button>
      )}
    </div>
  );
}

/** Close a Morpho loan with its own collateral in one transaction (flash-repay, sell collateral, return the rest). */
export function MorphoClose({ pos: p, onClose, onDone }: { pos: MorphoPosition; onClose: () => void; onDone: () => void }) {
  const { address } = useAccount();
  const tx = useSteps(undefined, "repay");
  const plan = [
    { key: "auth", label: "Allow the helper on Morpho" },
    { key: "close", label: `Sell ${p.market.collateral.symbol}, repay all ${p.market.loan.symbol}` },
    { key: "revoke", label: "Remove the helper's permission" }
  ];
  const left = Math.max(0, p.collateralUsd * 0.995 - p.debtUsd);
  async function go() {
    if (!address || !MORPHO_SWAP) return;
    const helper = MORPHO_SWAP;
    const ok = await tx.run(plan, async ({ client, send, skip }) => {
      const coll = (await client.readContract({ address: MORPHO, abi: morphoAbi, functionName: "position", args: [p.market.id as `0x${string}`, address] }))[2];
      const r = await route(p.market.collateral.address, p.market.loan.address, coll, helper);
      const authed = await client.readContract({ address: MORPHO, abi: morphoAbi, functionName: "isAuthorized", args: [address, helper] });
      if (authed) skip("auth"); else await send("auth", { address: MORPHO, abi: morphoAbi, functionName: "setAuthorization", args: [helper, true] });
      await send("close", { address: helper, abi: morphoSwapAbi, functionName: "close", args: [toParams(p.market.params), r.data, (BigInt(r.amountOut) * 995n) / 1000n] });
      await send("revoke", { address: MORPHO, abi: morphoAbi, functionName: "setAuthorization", args: [helper, false] });
    }, () => p.debtUsd, { batch: true });
    if (ok) onDone();
  }
  return (
    <Sheet title="Close with collateral" onClose={onClose} locked={tx.running}>
      {!tx.steps.length && (
        <>
          <div className="num" style={{ fontSize: 14, color: "var(--ink-2)" }}>Sells {p.collateral.toLocaleString(undefined, { maximumFractionDigits: 4 })} {p.market.collateral.symbol}, repays {p.debt.toLocaleString(undefined, { maximumFractionDigits: 2 })} {p.market.loan.symbol} and sends you about {usd(left)} in {p.market.loan.symbol}.</div>
          <Notice tone="warn">One transaction via a Morpho flash loan and KyberSwap (0.5% slippage limit). You get stablecoins back, not {p.market.collateral.symbol}.</Notice>
        </>
      )}
      <StepList steps={tx.steps} />
      {tx.error && <Notice tone="error">{tx.error}</Notice>}
      {tx.done && <Notice tone="ok">Closed. The rest is in your wallet as {p.market.loan.symbol}.</Notice>}
      {tx.done ? <button onClick={onClose} className="btn btn-dark" style={{ minHeight: 50 }}>Close</button> : (
        <button onClick={go} disabled={tx.running} className="btn btn-dark" style={{ minHeight: 50, opacity: tx.running ? 0.55 : 1 }}>{tx.running ? "Confirm in your wallet…" : tx.error ? "Try again" : "Close · 3 steps"}</button>
      )}
    </Sheet>
  );
}
