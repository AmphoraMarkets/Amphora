"use client";
import { useEffect, useMemo, useState } from "react";
import { useAccount, usePublicClient } from "wagmi";
import { useQuery } from "@tanstack/react-query";
import { formatUnits, maxUint256, parseUnits, type Address } from "viem";
import { AAVE_MARKETS, BORROW_TOKENS, COLLATERAL_TOKENS, WHYPE, erc20Abi, poolAbi, wethAbi } from "@/lib/aave";
import { KINETIQ, accountantAbi } from "@/lib/kinetiq";
import { hyperEvm } from "@/lib/chains";
import type { Quote } from "@/lib/rates";
import { pct, usd } from "@/lib/format";
import { useRisk } from "./hooks";
import { Notice, StepList } from "./Sheet";
import { useSteps } from "./useSteps";
import WalletButton from "./WalletButton";

type Coll = "HYPE" | "kHYPE";
const USDC = BORROW_TOKENS.USDC;
const MAX_ROUNDS = 5;
const MARGIN = 0.9; // stay 10% under the effective LTV on every round

async function swapTx(tokenIn: Address, tokenOut: Address, amountIn: bigint, sender: Address) {
  const q = await fetch(`/api/swap/quote?tokenIn=${tokenIn}&tokenOut=${tokenOut}&amountIn=${amountIn}`).then((r) => r.json());
  if (!q.routeSummary) throw new Error(q.error ?? "No swap route");
  const b = await fetch("/api/swap/build", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ routeSummary: q.routeSummary, sender, slippageBps: 50 }) }).then((r) => r.json());
  if (!b.data) throw new Error(b.error ?? "Could not build swap");
  return b as { to: Address; data: `0x${string}`; value: string };
}

/**
 * Leverage loop on HyperLend/HypurrFi: supply collateral, borrow USDC, swap it into more collateral,
 * supply again, up to a target leverage capped by Amphora's depth-based safe LTV. Unwind runs it backwards.
 */
export default function LeverageLoop() {
  const { address, isConnected } = useAccount();
  const client = usePublicClient({ chainId: hyperEvm.id });
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const [coll, setColl] = useState<Coll>("kHYPE");
  const [amount, setAmount] = useState("100");
  const [lev, setLev] = useState(1.8);
  const [unwind, setUnwind] = useState(false);
  const tx = useSteps(undefined, "leverage");
  const risk = useRisk();
  const rates = useQuery({ queryKey: ["rates", coll, "USDC"], queryFn: async () => (await (await fetch(`/api/rates?collateral=${coll}&borrow=USDC`)).json()) as { quotes: Quote[] } });
  const stake = useQuery({ queryKey: ["kinetiq"], queryFn: async () => (await (await fetch("/api/kinetiq")).json()) as { apy: number | null } });
  const kRate = useQuery({ queryKey: ["khype-rate"], enabled: !!client, queryFn: async () => Number(formatUnits(await client!.readContract({ address: KINETIQ.stakingAccountant, abi: accountantAbi, functionName: "kHYPEToHYPE", args: [10n ** 18n] }), 18)) });

  const lender = (rates.data?.quotes ?? []).find((q) => q.direct && q.open !== false);
  const hype = risk.data?.assets.find((a) => a.coin === "HYPE");
  const price = (hype?.mid ?? 0) * (coll === "kHYPE" ? kRate.data ?? 1 : 1);
  const safe = (hype?.safeLtv ?? 0) * (coll === "kHYPE" ? 0.9 : 1);
  const effLtv = Math.min(safe, lender?.maxLtv ?? 0) * MARGIN;
  // With MAX_ROUNDS loops at LTV l, leverage reaches 1 + l + l² + … + l^N.
  const maxLev = effLtv > 0 ? Array.from({ length: MAX_ROUNDS + 1 }, (_, i) => effLtv ** i).reduce((a, b) => a + b, 0) : 1;
  const L = Math.min(lev, maxLev);
  const c0 = Number(amount) || 0;
  const debtUsd = (L - 1) * c0 * price;
  const rounds = useMemo(() => {
    let room = c0 * price * effLtv, left = debtUsd, n = 0;
    while (left > 1 && n < MAX_ROUNDS) { const b = Math.min(room, left); left -= b; room = b * effLtv; n++; }
    return n;
  }, [c0, price, effLtv, debtUsd]);
  const stakeApy = coll === "kHYPE" ? (stake.data?.apy ?? 0) : 0;
  const netApy = lender ? (stakeApy * L - lender.borrowApy * (L - 1)) / 100 : 0;
  const liqDrop = L > 1 && lender ? 1 - (L - 1) / L / (lender.maxLtv + 0.05) : null;
  const tok = COLLATERAL_TOKENS[coll];

  async function open() {
    if (!address || !lender) return;
    const m = AAVE_MARKETS[lender.lender.id];
    const plan = [
      ...(coll === "HYPE" ? [{ key: "wrap", label: "Wrap HYPE" }] : []),
      { key: "ac", label: `Approve ${tok.symbol} for ${m.name}` },
      { key: "s0", label: `Supply ${c0} ${tok.symbol}` },
      { key: "au", label: "Approve USDC for the swap router" },
      ...Array.from({ length: rounds }, (_, i) => [
        { key: `b${i}`, label: `Round ${i + 1} · borrow USDC` },
        { key: `x${i}`, label: `Round ${i + 1} · swap to ${tok.symbol}` },
        { key: `p${i}`, label: `Round ${i + 1} · supply ${tok.symbol}` }
      ]).flat()
    ];
    await tx.run(plan, async ({ send, sendRaw, skip, client }) => {
      const c0Wei = parseUnits(c0.toFixed(8), 18);
      if (coll === "HYPE") {
        const have = await client.readContract({ address: WHYPE, abi: erc20Abi, functionName: "balanceOf", args: [address] });
        if (have >= c0Wei) skip("wrap"); else await send("wrap", { address: WHYPE, abi: wethAbi, functionName: "deposit", value: c0Wei - have });
      }
      const alc = await client.readContract({ address: tok.address, abi: erc20Abi, functionName: "allowance", args: [address, m.pool] });
      if (alc > 10n ** 30n) skip("ac"); else await send("ac", { address: tok.address, abi: erc20Abi, functionName: "approve", args: [m.pool, maxUint256] });
      await send("s0", { address: m.pool, abi: poolAbi, functionName: "supply", args: [tok.address, c0Wei, address, 0] });
      let left = parseUnits(debtUsd.toFixed(2), 6);
      let routerApproved = false;
      for (let i = 0; i < rounds; i++) {
        const acct = await client.readContract({ address: m.pool, abi: poolAbi, functionName: "getUserAccountData", args: [address] });
        const roomUsd = (Number(acct[2]) / 1e8) * MARGIN;
        let b = parseUnits(Math.max(0, roomUsd).toFixed(2), 6);
        if (b > left) b = left;
        if (b < 1_000_000n) { for (const k of [`b${i}`, `x${i}`, `p${i}`]) skip(k); if (!routerApproved) skip("au"); continue; }
        await send(`b${i}`, { address: m.pool, abi: poolAbi, functionName: "borrow", args: [USDC.address, b, 2n, 0, address] });
        const s = await swapTx(USDC.address, tok.address, b, address);
        if (!routerApproved) { await send("au", { address: USDC.address, abi: erc20Abi, functionName: "approve", args: [s.to, parseUnits(debtUsd.toFixed(2), 6) + 1_000_000n] }); routerApproved = true; }
        const before = await client.readContract({ address: tok.address, abi: erc20Abi, functionName: "balanceOf", args: [address] });
        await sendRaw(`x${i}`, { to: s.to, data: s.data, value: BigInt(s.value ?? "0") });
        const got = (await client.readContract({ address: tok.address, abi: erc20Abi, functionName: "balanceOf", args: [address] })) - before;
        await send(`p${i}`, { address: m.pool, abi: poolAbi, functionName: "supply", args: [tok.address, got, address, 0] });
        left -= b;
      }
    }, () => debtUsd);
  }

  async function close() {
    if (!address || !lender) return;
    const m = AAVE_MARKETS[lender.lender.id];
    const plan = [{ key: "ap", label: "Approve USDC for repay" }, { key: "ar", label: `Approve ${tok.symbol} for the swap router` }, ...Array.from({ length: 8 }, (_, i) => [
      { key: `w${i}`, label: `Round ${i + 1} · withdraw ${tok.symbol}` },
      { key: `x${i}`, label: `Round ${i + 1} · swap to USDC` },
      { key: `r${i}`, label: `Round ${i + 1} · repay USDC` }
    ]).flat(), { key: "fin", label: `Withdraw remaining ${tok.symbol}` }];
    await tx.run(plan, async ({ send, sendRaw, skip, client }) => {
      const alp = await client.readContract({ address: USDC.address, abi: erc20Abi, functionName: "allowance", args: [address, m.pool] });
      if (alp > 10n ** 30n) skip("ap"); else await send("ap", { address: USDC.address, abi: erc20Abi, functionName: "approve", args: [m.pool, maxUint256] });
      let routerOk = false;
      for (let i = 0; i < 8; i++) {
        const acct = await client.readContract({ address: m.pool, abi: poolAbi, functionName: "getUserAccountData", args: [address] });
        const [collB, debtB, , lt] = acct;
        if (debtB === 0n) { for (let j = i; j < 8; j++) for (const k of [`w${j}`, `x${j}`, `r${j}`]) skip(k); if (!routerOk) skip("ar"); break; }
        // Withdraw what keeps health factor ≥ 1.15, valued in USD, then convert to collateral units.
        const freeUsd = Math.max(0, Number(collB) / 1e8 - (Number(debtB) / 1e8) * 1.15 / (Number(lt) / 1e4));
        const debtUsdNow = (Number(debtB) / 1e8) * 1.01;
        const wUsd = Math.min(freeUsd * 0.95, debtUsdNow);
        if (wUsd < 1) throw new Error("Not enough free collateral to unwind further. Add collateral or repay some USDC first.");
        const wWei = parseUnits((wUsd / price).toFixed(8), 18);
        await send(`w${i}`, { address: m.pool, abi: poolAbi, functionName: "withdraw", args: [tok.address, wWei, address] });
        const s = await swapTx(tok.address, USDC.address, wWei, address);
        if (!routerOk) {
          const al = await client.readContract({ address: tok.address, abi: erc20Abi, functionName: "allowance", args: [address, s.to] });
          if (al >= wWei * 20n) skip("ar"); else await send("ar", { address: tok.address, abi: erc20Abi, functionName: "approve", args: [s.to, maxUint256] });
          routerOk = true;
        }
        const before = await client.readContract({ address: USDC.address, abi: erc20Abi, functionName: "balanceOf", args: [address] });
        await sendRaw(`x${i}`, { to: s.to, data: s.data, value: 0n });
        const got = (await client.readContract({ address: USDC.address, abi: erc20Abi, functionName: "balanceOf", args: [address] })) - before;
        await send(`r${i}`, { address: m.pool, abi: poolAbi, functionName: "repay", args: [USDC.address, got >= (debtB * 10n ** 6n) / 10n ** 8n ? maxUint256 : got, 2n, address] });
      }
      const after = await client.readContract({ address: m.pool, abi: poolAbi, functionName: "getUserAccountData", args: [address] });
      if (after[1] === 0n) await send("fin", { address: m.pool, abi: poolAbi, functionName: "withdraw", args: [tok.address, maxUint256, address] });
      else skip("fin");
    });
  }

  const pill = (on: boolean): React.CSSProperties => ({ flex: 1, minHeight: 42, border: 0, borderRadius: 999, background: on ? "var(--navy)" : "transparent", color: on ? "var(--on-navy)" : "var(--ink-2)", fontWeight: 600, fontSize: 14, cursor: "pointer" });
  const blocked = !lender ? "No open lender for this pair" : unwind ? null : c0 <= 0 ? "Enter an amount" : L <= 1.01 ? "Pick a leverage above 1×" : null;

  return (
    <div className="card" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <div className="serif" style={{ fontSize: 20, lineHeight: 1.25 }}>Leverage <em className="grad">loop</em></div>
        <span className="pill pill-mod">{lender ? lender.lender.name : "—"}</span>
      </div>
      <div role="tablist" style={{ display: "flex", gap: 4, padding: 4, background: "var(--surface-2)", borderRadius: 999 }}>
        <button role="tab" aria-selected={!unwind} onClick={() => { setUnwind(false); tx.reset(); }} style={pill(!unwind)}>Open</button>
        <button role="tab" aria-selected={unwind} onClick={() => { setUnwind(true); tx.reset(); }} style={pill(unwind)}>Unwind</button>
      </div>
      <div style={{ display: "flex", gap: 6 }}>
        {(["kHYPE", "HYPE"] as Coll[]).map((c) => <button key={c} onClick={() => setColl(c)} aria-pressed={coll === c} style={{ minHeight: 40, padding: "0 14px", borderRadius: 999, border: 0, cursor: "pointer", fontWeight: 600, fontSize: 14, background: coll === c ? "var(--navy)" : "var(--surface)", color: coll === c ? "var(--on-navy)" : "var(--ink)", boxShadow: coll === c ? "none" : "inset 0 0 0 1px var(--line-2)" }}>{c}</button>)}
      </div>
      {!unwind ? (
        <>
          <div style={{ background: "var(--surface-2)", borderRadius: 16, padding: "10px 14px", display: "flex", alignItems: "center", gap: 10 }}>
            <label htmlFor="lamt" style={{ position: "absolute", left: -9999 }}>Starting collateral</label>
            <input id="lamt" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^0-9.]/g, ""))} className="num" style={{ flexGrow: 1, minWidth: 0, border: 0, background: "transparent", fontSize: 26, fontWeight: 600, minHeight: 44, outline: "none", color: "var(--ink)" }} />
            <span style={{ fontWeight: 600 }}>{coll}</span>
          </div>
          <div>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}><label htmlFor="lev" className="label">Target leverage</label><span className="num" style={{ fontSize: 22, fontWeight: 600 }}>{L.toFixed(2)}×</span></div>
            <input id="lev" type="range" min={1} max={Math.max(1.01, maxLev)} step={0.05} value={Math.min(lev, maxLev)} onChange={(e) => setLev(Number(e.target.value))} style={{ width: "100%", minHeight: 44 }} />
            <div style={{ fontSize: 12, color: "var(--muted)" }}>Max {maxLev.toFixed(2)}× from depth-based safe LTV {pct(safe, 0)} and {lender?.lender.name ?? "lender"} max LTV {lender ? pct(lender.maxLtv, 0) : "—"}, with a 10% buffer.</div>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 8 }}>
            {[["Exposure", `${(c0 * L).toLocaleString(undefined, { maximumFractionDigits: 2 })} ${coll}`], ["USDC borrowed", usd(debtUsd)], ["Net yield", lender ? `${netApy >= 0 ? "+" : ""}${pct(netApy, 2)}` : "—"], ["Liquidation if price falls", liqDrop != null ? `~${Math.round(liqDrop * 100)}%` : "—"]].map(([l, v]) => (
              <div key={l} style={{ background: "var(--surface-2)", borderRadius: 12, padding: "8px 10px" }}><div style={{ fontSize: 11, color: "var(--muted)" }}>{l}</div><div className="num" style={{ fontSize: 15, fontWeight: 600, color: l === "Net yield" && netApy < 0 ? "var(--err-fg)" : undefined }}>{v}</div></div>
            ))}
          </div>
          {lender && netApy < 0 && <Notice tone="warn">Borrowing USDC ({pct(lender.borrowApy / 100, 2)}) costs more than {coll === "kHYPE" ? `kHYPE staking pays (${pct(stakeApy / 100, 2)})` : "HYPE earns while held"}. This loop is a bet on {coll} going up, not a yield trade.</Notice>}
          <div style={{ fontSize: 12, color: "var(--muted)" }}>{rounds} loop round{rounds === 1 ? "" : "s"} · about {3 * rounds + (coll === "HYPE" ? 4 : 3)} signatures</div>
        </>
      ) : (
        <Notice tone="warn">Unwind sells {coll} for USDC in rounds to repay your {lender?.lender.name ?? ""} USDC loan, keeping health factor above 1.15, then withdraws what is left. Each round is three signatures.</Notice>
      )}
      <StepList steps={tx.steps} />
      {tx.error && <Notice tone="error">{tx.error} Your position is safe where it stopped; check it on the Dashboard.</Notice>}
      {tx.done && <Notice tone="ok">{unwind ? "Unwound." : `Done. You hold about ${L.toFixed(2)}× ${coll}.`} See the position on the Dashboard.</Notice>}
      {!mounted ? null : !isConnected ? <div style={{ display: "flex", justifyContent: "center" }}><WalletButton /></div> : (
        <button onClick={() => (unwind ? close() : open())} disabled={!!blocked || tx.running} className="btn btn-dark" style={{ minHeight: 50, opacity: blocked || tx.running ? 0.55 : 1 }}>{tx.running ? "Confirm in your wallet…" : blocked ?? (unwind ? "Unwind" : `Open ${L.toFixed(2)}× ${coll}`)}</button>
      )}
      <p style={{ margin: 0, fontSize: 12, color: "var(--muted)", lineHeight: 1.5 }}>Each round borrows only what the lender allows on your account minus a 10% buffer, and swaps through KyberSwap with 0.5% max slippage. Leverage multiplies losses as well as gains.</p>
    </div>
  );
}
