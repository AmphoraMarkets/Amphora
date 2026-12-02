"use client";
import { useEffect, useState } from "react";
import { useAccount, useBalance, usePublicClient } from "wagmi";
import { useQuery } from "@tanstack/react-query";
import { formatUnits, parseUnits, type Address } from "viem";
import { NATIVE, SWAP_TOKENS, type RouteSummary, type SwapToken } from "@/lib/swap";
import { erc20Abi } from "@/lib/aave";
import { hyperEvm } from "@/lib/chains";
import { usd } from "@/lib/format";
import { Logo } from "../Logo";
import { Icon } from "../Icon";
import { Notice, StepList } from "./Sheet";
import { useSteps } from "./useSteps";
import WalletButton from "./WalletButton";

const bySym = (s?: string | null) => SWAP_TOKENS.find((t) => t.symbol.toLowerCase() === (s ?? "").toLowerCase());

function useTokenBalance(t: SwapToken, user?: Address, refresh?: unknown) {
  const client = usePublicClient({ chainId: hyperEvm.id });
  const native = useBalance({ address: user, chainId: hyperEvm.id, query: { enabled: !!user && t.address === NATIVE } });
  const erc = useQuery({ queryKey: ["bal", t.address, user, refresh], enabled: !!user && !!client && t.address !== NATIVE, queryFn: () => client!.readContract({ address: t.address, abi: erc20Abi, functionName: "balanceOf", args: [user!] }) });
  const raw = t.address === NATIVE ? native.data?.value : erc.data;
  return raw != null ? Number(formatUnits(raw, t.decimals)) : 0;
}

function TokenSelect({ value, onChange, exclude }: { value: SwapToken; onChange: (t: SwapToken) => void; exclude: SwapToken }) {
  return (
    <label style={{ display: "inline-flex", alignItems: "center", gap: 6, background: "var(--surface)", borderRadius: 999, padding: "6px 10px 6px 6px", boxShadow: "inset 0 0 0 1px var(--line-2)", position: "relative" }}>
      <Logo name={value.logo} size={24} />
      <select value={value.symbol} onChange={(e) => onChange(bySym(e.target.value)!)} aria-label="Token" style={{ appearance: "none", border: 0, background: "transparent", fontWeight: 600, fontSize: 15, paddingRight: 14, cursor: "pointer", color: "var(--ink)" }}>
        {SWAP_TOKENS.filter((t) => t.symbol !== exclude.symbol).map((t) => <option key={t.symbol} value={t.symbol}>{t.symbol}</option>)}
      </select>
      <span aria-hidden style={{ position: "absolute", right: 10, fontSize: 10, color: "var(--muted)" }}>▼</span>
    </label>
  );
}

/** Swap any listed HyperEVM token through the KyberSwap aggregator, signed from the wallet. */
export default function SwapPanel({ from: f0, to: t0 }: { from?: string | null; to?: string | null }) {
  const { address, isConnected } = useAccount();
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const [from, setFrom] = useState<SwapToken>(bySym(f0) ?? SWAP_TOKENS[0]);
  const [to, setTo] = useState<SwapToken>(bySym(t0) && bySym(t0)!.symbol !== (bySym(f0) ?? SWAP_TOKENS[0]).symbol ? bySym(t0)! : SWAP_TOKENS[1]);
  const [amount, setAmount] = useState("");
  const [slip, setSlip] = useState(50);
  const [debounced, setDebounced] = useState("");
  useEffect(() => { const t = setTimeout(() => setDebounced(amount), 400); return () => clearTimeout(t); }, [amount]);
  const tx = useSteps(undefined, "swap");
  const bal = useTokenBalance(from, address, tx.done);
  const qty = Number(debounced) || 0;
  const amountIn = qty > 0 ? parseUnits(qty.toFixed(Math.min(from.decimals, 8)), from.decimals) : 0n;

  const quote = useQuery({
    queryKey: ["swap-quote", from.address, to.address, amountIn.toString()],
    enabled: amountIn > 0n,
    refetchInterval: 15_000,
    queryFn: async () => {
      const r = await fetch(`/api/swap/quote?tokenIn=${from.address}&tokenOut=${to.address}&amountIn=${amountIn}`);
      const j = await r.json();
      if (!r.ok) throw new Error(j.error ?? "No route");
      return j as { routeSummary: RouteSummary; router: Address };
    }
  });
  const rs = quote.data?.routeSummary;
  const out = rs ? Number(formatUnits(BigInt(rs.amountOut), to.decimals)) : 0;
  const inUsd = rs ? Number(rs.amountInUsd) : 0, outUsd = rs ? Number(rs.amountOutUsd) : 0;
  const impact = inUsd > 0 ? (inUsd - outUsd) / inUsd : 0;
  const dexes = rs ? [...new Set(rs.route.flat().map((h) => h.exchange))] : [];
  const blocked = qty <= 0 ? "Enter an amount" : qty > bal + 1e-12 ? `Not enough ${from.symbol}` : quote.isError ? "No route for this pair" : !rs ? "Finding the best route…" : impact > 0.05 ? "Price impact above 5%" : null;

  async function go() {
    if (!address || !rs) return;
    const isNative = from.address === NATIVE;
    await tx.run([...(isNative ? [] : [{ key: "approve", label: `Approve ${from.symbol}` }]), { key: "swap", label: `Swap ${qty} ${from.symbol} → ${to.symbol}` }], async ({ send, sendRaw, skip, client }) => {
      const r = await fetch("/api/swap/build", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ routeSummary: rs, sender: address, slippageBps: slip }) });
      const b = await r.json();
      if (!r.ok) throw new Error(b.error ?? "Could not build swap");
      if (!isNative) {
        const al = await client.readContract({ address: from.address, abi: erc20Abi, functionName: "allowance", args: [address, b.to] });
        if (al >= amountIn) skip("approve"); else await send("approve", { address: from.address, abi: erc20Abi, functionName: "approve", args: [b.to, amountIn] });
      }
      await sendRaw("swap", { to: b.to, data: b.data, value: BigInt(b.value ?? "0") });
    }, () => inUsd, { batch: true });
  }

  const fmt = (n: number) => n.toLocaleString(undefined, { maximumFractionDigits: n >= 1000 ? 2 : 6 });
  return (
    <div className="card" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <div style={{ fontSize: 17, fontWeight: 600 }}>Swap on HyperEVM</div>
        <div role="radiogroup" aria-label="Slippage" style={{ display: "flex", gap: 4 }}>
          {[30, 50, 100].map((b) => <button key={b} role="radio" aria-checked={slip === b} onClick={() => setSlip(b)} style={{ minHeight: 32, padding: "0 10px", borderRadius: 999, border: 0, fontSize: 12, fontWeight: 600, cursor: "pointer", background: slip === b ? "var(--navy)" : "var(--surface-2)", color: slip === b ? "var(--on-navy)" : "var(--ink-2)" }}>{b / 100}%</button>)}
        </div>
      </div>
      <div style={{ background: "var(--surface-2)", borderRadius: 16, padding: "10px 14px" }}>
        <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, color: "var(--muted)" }}><span>You pay</span>{mounted && isConnected && <button aria-label={`Use full balance, ${fmt(bal)}`} onClick={() => setAmount(String(Math.max(0, from.address === NATIVE ? bal - 0.02 : bal)))} style={{ border: 0, background: "transparent", color: "var(--aqua-deep)", fontSize: 12, cursor: "pointer", minHeight: 28 }}>{`Balance ${fmt(bal)}`}</button>}</div>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <input inputMode="decimal" placeholder="0" aria-label="Amount to pay" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^0-9.]/g, ""))} className="num" style={{ flexGrow: 1, minWidth: 0, border: 0, background: "transparent", fontSize: 26, fontWeight: 600, minHeight: 44, outline: "none", color: "var(--ink)" }} />
          <TokenSelect value={from} onChange={setFrom} exclude={to} />
        </div>
      </div>
      <button onClick={() => { setFrom(to); setTo(from); setAmount(""); }} aria-label="Switch tokens" style={{ alignSelf: "center", width: 40, height: 40, margin: "-18px 0", zIndex: 1, borderRadius: 999, border: "3px solid #fff", background: "var(--hero)", color: "#fff", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center" }}><Icon name="swap" size={16} /></button>
      <div style={{ background: "var(--surface-2)", borderRadius: 16, padding: "10px 14px" }}>
        <div style={{ fontSize: 12, color: "var(--muted)" }}>You receive</div>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <div className="num" style={{ flexGrow: 1, fontSize: 26, fontWeight: 600, minHeight: 44, display: "flex", alignItems: "center", color: quote.isFetching ? "var(--muted)" : "var(--ink)" }}>{out ? fmt(out) : "0"}</div>
          <TokenSelect value={to} onChange={setTo} exclude={from} />
        </div>
      </div>
      {rs && (
        <div className="num" style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 12, color: "var(--ink-2)" }}>
          <div style={{ display: "flex", justifyContent: "space-between" }}><span>Rate</span><span>1 {from.symbol} = {fmt(out / qty)} {to.symbol}</span></div>
          <div style={{ display: "flex", justifyContent: "space-between" }}><span>Value</span><span>{usd(inUsd)} → {usd(outUsd)}</span></div>
          <div style={{ display: "flex", justifyContent: "space-between" }}><span>Price impact</span><span style={{ color: impact > 0.01 ? "var(--err-fg)" : undefined }}>{(impact * 100).toFixed(2)}%</span></div>
          <div style={{ display: "flex", justifyContent: "space-between" }}><span>Min. received</span><span>{fmt(out * (1 - slip / 10_000))} {to.symbol}</span></div>
          <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}><span>Route</span><span style={{ textAlign: "right" }}>{dexes.slice(0, 3).join(", ")}{dexes.length > 3 ? ` +${dexes.length - 3}` : ""}</span></div>
        </div>
      )}
      <StepList steps={tx.steps} />
      {tx.error && <Notice tone="error">{tx.error}</Notice>}
      {tx.done && <Notice tone="ok">Swapped. {to.symbol} is in your wallet on HyperEVM.</Notice>}
      {!mounted ? null : !isConnected ? <div style={{ display: "flex", justifyContent: "center" }}><WalletButton /></div> : (
        <button onClick={() => { tx.reset(); go(); }} disabled={!!blocked || tx.running} className="btn btn-dark" style={{ minHeight: 50, opacity: blocked || tx.running ? 0.55 : 1 }}>{tx.running ? "Confirm in your wallet…" : blocked ?? `Swap to ${to.symbol}`}</button>
      )}
      <p style={{ margin: 0, fontSize: 12, color: "var(--muted)", lineHeight: 1.5 }}>Routed by the KyberSwap aggregator across HyperEVM DEXes. Amphora adds no fee. The swap reverts if the price moves more than your slippage.</p>
    </div>
  );
}
