"use client";
import { useEffect, useState } from "react";
import { useAccount, useBalance, usePublicClient } from "wagmi";
import { useQuery } from "@tanstack/react-query";
import { formatUnits, parseUnits, type Address } from "viem";
import { erc20Abi } from "@/lib/aave";
import { hyperEvm } from "@/lib/chains";
import { NATIVE, type PendleMarket, type PendleQuote } from "@/lib/pendleShared";
import { pct, usd } from "@/lib/format";
import { Notice, Sheet, StepList } from "./Sheet";
import { useSteps } from "./useSteps";
import WalletButton from "./WalletButton";

const dateOf = (s: string) => new Date(s).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
const daysTo = (s: string) => Math.max(0, Math.round((new Date(s).getTime() - Date.now()) / 86400_000));

async function quote(p: { receiver: Address; tokenIn: Address; amountIn: bigint; tokenOut: Address }) {
  const r = await fetch(`/api/pendle/quote?receiver=${p.receiver}&tokenIn=${p.tokenIn}&tokenOut=${p.tokenOut}&amountIn=${p.amountIn}&slippage=0.005`);
  const j = await r.json();
  if (!r.ok) throw new Error(j.error ?? "No route");
  return j as PendleQuote;
}

/** Shared runner: approve if Pendle asks for it, then send a fresh route so the price is current at signing time. */
function usePendleTx() {
  const tx = useSteps(undefined, "lend");
  const { address } = useAccount();
  async function exec(label: string, tokenIn: Address, amountIn: bigint, tokenOut: Address) {
    if (!address) return false;
    return tx.run([...(tokenIn !== NATIVE ? [{ key: "approve", label: "Approve for Pendle" }] : []), { key: "swap", label }], async ({ client, send, sendRaw, skip }) => {
      const q = await quote({ receiver: address, tokenIn, amountIn, tokenOut });
      if (tokenIn !== NATIVE) {
        const al = await client.readContract({ address: tokenIn, abi: erc20Abi, functionName: "allowance", args: [address, q.to] });
        if (al >= amountIn) skip("approve"); else await send("approve", { address: tokenIn, abi: erc20Abi, functionName: "approve", args: [q.to, amountIn] });
      }
      await sendRaw("swap", { to: q.to, data: q.data, value: BigInt(q.value) });
    }, undefined, { batch: true });
  }
  return { tx, exec };
}

function BuySheet({ m, onClose, onDone }: { m: PendleMarket; onClose: () => void; onDone: () => void }) {
  const { address, isConnected } = useAccount();
  const client = usePublicClient({ chainId: hyperEvm.id });
  const [useNative, setUseNative] = useState(true);
  const [amount, setAmount] = useState("");
  const [q, setQ] = useState<PendleQuote | null>(null);
  const [qErr, setQErr] = useState<string | null>(null);
  const { tx, exec } = usePendleTx();
  const native = useBalance({ address, chainId: hyperEvm.id, query: { enabled: !!address } });
  const und = useQuery({ queryKey: ["bal", m.underlying, address, tx.done], enabled: !!address && !!client, queryFn: () => client!.readContract({ address: m.underlying, abi: erc20Abi, functionName: "balanceOf", args: [address!] }) });
  const have = useNative ? Number(formatUnits(native.data?.value ?? 0n, 18)) - 0.02 : Number(formatUnits(und.data ?? 0n, 18));
  const qty = Number(amount) || 0;
  const wei = qty > 0 ? parseUnits(qty.toFixed(8), 18) : 0n;
  const tokenIn = useNative ? NATIVE : m.underlying;
  useEffect(() => {
    setQ(null); setQErr(null);
    if (!address || wei === 0n) return;
    const t = setTimeout(() => quote({ receiver: address, tokenIn, amountIn: wei, tokenOut: m.pt }).then(setQ).catch((e) => setQErr(String(e.message ?? e))), 400);
    return () => clearTimeout(t);
  }, [address, amount, useNative]); // eslint-disable-line react-hooks/exhaustive-deps
  const out = q ? Number(formatUnits(BigInt(q.out), 18)) : 0;
  const blocked = qty <= 0 ? "Enter an amount" : qty > have ? `Not enough ${useNative ? "HYPE" : m.name}` : !q ? (qErr ?? "Getting a price…") : Math.abs(q.priceImpact) > 0.02 ? "Price impact above 2%, try less" : null;

  return (
    <Sheet title={`Fixed yield · ${m.name}`} onClose={onClose} locked={tx.running}>
      {!tx.steps.length && (
        <>
          <div style={{ display: "flex", justifyContent: "space-between", background: "var(--ok-bg)", borderRadius: 14, padding: "10px 12px" }}><span>Fixed APY until {dateOf(m.expiry)}</span><b className="num" style={{ color: "var(--ok-fg)" }}>{pct(m.fixedApy / 100, 2)}</b></div>
          <div role="tablist" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6, background: "var(--surface-2)", padding: 4, borderRadius: 14 }}>
            {[true, false].map((n) => <button key={String(n)} role="tab" aria-selected={useNative === n} onClick={() => setUseNative(n)} style={{ minHeight: 40, border: 0, borderRadius: 10, cursor: "pointer", fontWeight: 600, fontSize: 14, background: useNative === n ? "var(--surface)" : "transparent", color: "var(--ink)" }}>Pay with {n ? "HYPE" : m.name}</button>)}
          </div>
          <div style={{ background: "var(--surface-2)", borderRadius: 16, padding: "10px 14px", display: "flex", alignItems: "center", gap: 10 }}>
            <input inputMode="decimal" placeholder="0" aria-label="Amount" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^0-9.]/g, ""))} className="num" style={{ flexGrow: 1, minWidth: 0, border: 0, background: "transparent", fontSize: 26, fontWeight: 600, minHeight: 44, outline: "none", color: "var(--ink)" }} />
            <button onClick={() => setAmount(Math.max(0, have).toFixed(6))} className="btn btn-ghost" style={{ minHeight: 36, padding: "0 12px", fontSize: 13 }}>Max</button>
          </div>
          <div className="num" style={{ fontSize: 12, color: "var(--muted)" }}>Wallet {Math.max(0, have).toLocaleString(undefined, { maximumFractionDigits: 4 })} {useNative ? "HYPE" : m.name}</div>
          {q && (
            <div style={{ display: "flex", flexDirection: "column", gap: 6, fontSize: 13, color: "var(--ink-2)" }}>
              <div className="num" style={{ display: "flex", justifyContent: "space-between" }}><span>You get</span><span>{out.toLocaleString(undefined, { maximumFractionDigits: 4 })} PT-{m.name}</span></div>
              <div className="num" style={{ display: "flex", justifyContent: "space-between" }}><span>Price impact</span><span>{pct(Math.abs(q.priceImpact), 2)}</span></div>
            </div>
          )}
          <Notice tone="warn">At maturity ({daysTo(m.expiry)} days) each PT redeems for its full value, paid in {m.name}. Selling before then uses the market price, which can be lower. {m.name} itself carries its issuer&apos;s risk.</Notice>
        </>
      )}
      <StepList steps={tx.steps} />
      {tx.error && <Notice tone="error">{tx.error}</Notice>}
      {tx.done && <Notice tone="ok">Locked in. Your PT is in your wallet; sell or redeem it from Earn.</Notice>}
      {!isConnected ? <div style={{ display: "flex", justifyContent: "center" }}><WalletButton /></div> : tx.done ? <button onClick={onClose} className="btn btn-dark" style={{ minHeight: 50 }}>Close</button> : (
        <button onClick={async () => { if (await exec(`Buy PT-${m.name}`, tokenIn, wei, m.pt)) onDone(); }} disabled={!!blocked || tx.running} className="btn btn-dark" style={{ minHeight: 50, opacity: blocked || tx.running ? 0.55 : 1 }}>{tx.running ? "Confirm in your wallet…" : blocked ?? (tx.error ? "Try again" : "Lock fixed yield")}</button>
      )}
      <p style={{ margin: 0, fontSize: 12, color: "var(--muted)", lineHeight: 1.5 }}>Routed by Pendle&apos;s router on HyperEVM, signed from your wallet. Slippage limit 0.5%.</p>
    </Sheet>
  );
}

function SellSheet({ m, amount, onClose, onDone }: { m: PendleMarket; amount: bigint; onClose: () => void; onDone: () => void }) {
  const { address } = useAccount();
  const [q, setQ] = useState<PendleQuote | null>(null);
  const [qErr, setQErr] = useState<string | null>(null);
  const { tx, exec } = usePendleTx();
  const matured = new Date(m.expiry).getTime() <= Date.now();
  useEffect(() => { if (address) quote({ receiver: address, tokenIn: m.pt, amountIn: amount, tokenOut: m.underlying }).then(setQ).catch((e) => setQErr(String(e.message ?? e))); }, [address]); // eslint-disable-line react-hooks/exhaustive-deps
  const pts = Number(formatUnits(amount, 18));
  const out = q ? Number(formatUnits(BigInt(q.out), 18)) : 0;
  return (
    <Sheet title={`${matured ? "Redeem" : "Sell"} PT-${m.name}`} onClose={onClose} locked={tx.running}>
      {!tx.steps.length && (
        <div style={{ display: "flex", flexDirection: "column", gap: 6, fontSize: 14 }}>
          <div className="num" style={{ display: "flex", justifyContent: "space-between" }}><span>You hold</span><span>{pts.toLocaleString(undefined, { maximumFractionDigits: 4 })} PT</span></div>
          <div className="num" style={{ display: "flex", justifyContent: "space-between" }}><span>You receive</span><span>{q ? `${out.toLocaleString(undefined, { maximumFractionDigits: 4 })} ${m.name}` : qErr ?? "…"}</span></div>
          {!matured && <Notice tone="warn">Before {dateOf(m.expiry)} this sells at the market price instead of the full value at maturity.</Notice>}
        </div>
      )}
      <StepList steps={tx.steps} />
      {tx.error && <Notice tone="error">{tx.error}</Notice>}
      {tx.done && <Notice tone="ok">Done. {m.name} is in your wallet.</Notice>}
      {tx.done ? <button onClick={onClose} className="btn btn-dark" style={{ minHeight: 50 }}>Close</button> : (
        <button onClick={async () => { if (await exec(`${matured ? "Redeem" : "Sell"} PT-${m.name}`, m.pt, amount, m.underlying)) onDone(); }} disabled={!q || tx.running} className="btn btn-dark" style={{ minHeight: 50, opacity: !q || tx.running ? 0.55 : 1 }}>{tx.running ? "Confirm in your wallet…" : matured ? "Redeem" : "Sell"}</button>
      )}
    </Sheet>
  );
}

/** Pendle PT markets on HyperEVM: lock a fixed rate until maturity, and sell or redeem held PTs. */
export default function FixedYield() {
  const { address } = useAccount();
  const [buy, setBuy] = useState<PendleMarket | null>(null);
  const [sell, setSell] = useState<{ m: PendleMarket; amount: bigint } | null>(null);
  const q = useQuery({ queryKey: ["pendle"], queryFn: async () => (await (await fetch("/api/pendle")).json()) as { markets?: PendleMarket[] }, staleTime: 120_000 });
  const h = useQuery({ queryKey: ["pendle-h", address], enabled: !!address, queryFn: async () => ((await (await fetch(`/api/pendle?user=${address}`)).json()) as { holdings?: { market: Address; amount: string }[] }).holdings ?? [] });
  const markets = q.data?.markets ?? [];
  if (!q.isLoading && markets.length === 0) return null;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div className="label">Fixed yield · Pendle</div>
      {q.isLoading && <div className="shim" style={{ height: 80, borderRadius: 18 }} />}
      {markets.map((m) => {
        const held = h.data?.find((x) => x.market.toLowerCase() === m.market.toLowerCase());
        return (
          <div key={m.market} className="card rise" style={{ padding: 14, display: "flex", flexDirection: "column", gap: 10 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
              <span aria-hidden style={{ width: 36, height: 36, borderRadius: "50%", background: "var(--hero)", color: "#fff", display: "flex", alignItems: "center", justifyContent: "center", fontWeight: 700, fontSize: 12 }}>PT</span>
              <div style={{ flexGrow: 1, minWidth: 0 }}>
                <div style={{ fontSize: 16, fontWeight: 600 }}>PT-{m.name}</div>
                <div style={{ fontSize: 12, color: "var(--muted)" }}>Matures {dateOf(m.expiry)} · {usd(m.liquidityUsd, true)} liquidity</div>
              </div>
              <div style={{ textAlign: "right" }}>
                <div className="num" style={{ fontSize: 18, fontWeight: 600, color: "var(--aqua-deep)" }}>{pct(m.fixedApy / 100, 2)}</div>
                <div style={{ fontSize: 12, color: "var(--muted)" }}>fixed</div>
              </div>
            </div>
            <div style={{ display: "flex", gap: 8 }}>
              <button onClick={() => setBuy(m)} className="btn btn-dark" style={{ flexGrow: 1, minHeight: 44, fontSize: 14 }}>Lock rate</button>
              {held && <button onClick={() => setSell({ m, amount: BigInt(held.amount) })} className="btn btn-ghost" style={{ minHeight: 44, fontSize: 14, padding: "0 14px" }}>{new Date(m.expiry).getTime() <= Date.now() ? "Redeem" : "Sell"} {Number(formatUnits(BigInt(held.amount), 18)).toLocaleString(undefined, { maximumFractionDigits: 3 })}</button>}
            </div>
          </div>
        );
      })}
      <p style={{ margin: 0, fontSize: 12, color: "var(--muted)", lineHeight: 1.5 }}>Rates and routes from Pendle. A PT is a discounted claim on the asset at maturity; the discount is your fixed yield.</p>
      {buy && <BuySheet m={buy} onClose={() => setBuy(null)} onDone={() => h.refetch()} />}
      {sell && <SellSheet m={sell.m} amount={sell.amount} onClose={() => setSell(null)} onDone={() => h.refetch()} />}
    </div>
  );
}
