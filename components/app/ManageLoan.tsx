"use client";
import { useEffect, useMemo, useState } from "react";
import { useAccount } from "wagmi";
import { formatUnits, maxUint256, parseUnits, type Address } from "viem";
import { AAVE_MARKETS, PORTFOLIO_TOKENS, WHYPE, erc20Abi, poolAbi, priceOf, wethAbi, type LenderPosition } from "@/lib/aave";
import { hyperEvm } from "@/lib/chains";
import { usePublicClient } from "wagmi";
import { Notice, Sheet, StepList } from "./Sheet";
import { useSteps } from "./useSteps";

type Mode = "repay" | "add" | "withdraw";
type Asset = { symbol: string; address: Address; decimals: number; held: number };
const COLL_SYMBOLS = ["HYPE", "kHYPE", "BTC", "ETH"];

/** Repay debt, add collateral or withdraw on an Aave-style lender, straight from the wallet. */
export default function ManageLoan({ position: p, mids, initial = "repay", onClose, onDone }: { position: LenderPosition; mids: Record<string, number>; initial?: Mode; onClose: () => void; onDone: () => void }) {
  const m = AAVE_MARKETS[p.id];
  const { address } = useAccount();
  const client = usePublicClient({ chainId: hyperEvm.id });
  const tx = useSteps(undefined, "repay");
  const [mode, setMode] = useState<Mode>(initial === "repay" && !p.borrowed.length ? "add" : initial);
  const assets: Asset[] = useMemo(() => {
    if (mode === "repay") return p.borrowed.map((b) => ({ ...b, held: b.amount }));
    if (mode === "withdraw") return p.supplied.map((s) => ({ ...s, held: s.amount }));
    const list = PORTFOLIO_TOKENS.filter((t) => COLL_SYMBOLS.includes(t.symbol) || p.supplied.some((s) => s.symbol === t.symbol && s.collateral));
    return list.map((t) => ({ symbol: t.symbol, address: t.address, decimals: t.decimals, held: p.supplied.find((s) => s.symbol === t.symbol)?.amount ?? 0 }));
  }, [mode, p]);
  const [sym, setSym] = useState(assets[0]?.symbol ?? "");
  useEffect(() => { if (!assets.some((a) => a.symbol === sym)) setSym(assets[0]?.symbol ?? ""); }, [assets, sym]);
  const asset = assets.find((a) => a.symbol === sym);
  const [amount, setAmount] = useState("");
  const [isMax, setIsMax] = useState(false);
  const [wallet, setWallet] = useState<{ token: number; native: number } | null>(null);

  useEffect(() => {
    if (!address || !client || !asset) return;
    let live = true;
    Promise.all([
      client.readContract({ address: asset.address, abi: erc20Abi, functionName: "balanceOf", args: [address] }),
      asset.address === WHYPE ? client.getBalance({ address }) : Promise.resolve(0n)
    ]).then(([t, n]) => live && setWallet({ token: Number(formatUnits(t, asset.decimals)), native: Number(formatUnits(n, 18)) })).catch(() => {});
    return () => { live = false; };
  }, [address, client, asset, tx.done]);

  const price = asset ? priceOf(asset.symbol, mids) : 0;
  const collLt = p.collateralUsd * p.liqThreshold;
  const qty = isMax && asset ? (mode === "withdraw" ? maxWithdraw() : asset.held) : Number(amount) || 0;
  const usdVal = qty * price;
  const newDebt = mode === "repay" ? Math.max(0, p.debtUsd - usdVal) : p.debtUsd;
  const newCollLt = mode === "add" ? collLt + usdVal * p.liqThreshold : mode === "withdraw" ? collLt - usdVal * p.liqThreshold : collLt;
  const hfAfter = newDebt > 0.01 ? newCollLt / newDebt : null;

  function maxWithdraw() {
    if (!asset) return 0;
    if (p.debtUsd < 0.01) return asset.held;
    const roomUsd = Math.max(0, (collLt - 1.25 * p.debtUsd) / (p.liqThreshold || 1));
    return Math.min(asset.held, price ? roomUsd / price : 0);
  }

  const walletHas = (wallet?.token ?? 0) + (asset?.address === WHYPE ? (wallet?.native ?? 0) : 0);
  const blocked =
    !asset || qty <= 0 ? "Enter an amount" :
    (mode === "repay" || mode === "add") && walletHas < qty * (mode === "repay" && isMax ? 1.001 : 1) ? `Not enough ${asset.symbol} in your wallet on HyperEVM` :
    mode === "withdraw" && qty > asset.held + 1e-9 ? "More than you supplied" :
    mode === "withdraw" && hfAfter != null && hfAfter < 1.05 ? "This would put the loan at liquidation" : null;

  async function go() {
    if (!address || !asset) return;
    const wei = parseUnits(qty.toFixed(Math.min(asset.decimals, 8)), asset.decimals);
    const native = asset.address === WHYPE;
    if (mode === "repay") {
      const need = isMax ? (wei * 1002n) / 1000n : wei;
      await tx.run([...(native ? [{ key: "wrap", label: "Wrap HYPE" }] : []), { key: "approve", label: `Approve ${asset.symbol}` }, { key: "repay", label: `Repay ${isMax ? "all" : qty.toLocaleString()} ${asset.symbol}` }], async ({ send, skip, client }) => {
        if (native) {
          const have = await client.readContract({ address: WHYPE, abi: erc20Abi, functionName: "balanceOf", args: [address] });
          if (have >= need) skip("wrap"); else await send("wrap", { address: WHYPE, abi: wethAbi, functionName: "deposit", value: need - have });
        }
        const al = await client.readContract({ address: asset.address, abi: erc20Abi, functionName: "allowance", args: [address, m.pool] });
        if (al >= need) skip("approve"); else await send("approve", { address: asset.address, abi: erc20Abi, functionName: "approve", args: [m.pool, need] });
        await send("repay", { address: m.pool, abi: poolAbi, functionName: "repay", args: [asset.address, isMax ? maxUint256 : wei, 2n, address] });
      }, undefined, { batch: true });
    } else if (mode === "add") {
      await tx.run([...(native ? [{ key: "wrap", label: "Wrap HYPE" }] : []), { key: "approve", label: `Approve ${asset.symbol}` }, { key: "supply", label: `Supply ${qty.toLocaleString()} ${asset.symbol}` }], async ({ send, skip, client }) => {
        if (native) {
          const have = await client.readContract({ address: WHYPE, abi: erc20Abi, functionName: "balanceOf", args: [address] });
          if (have >= wei) skip("wrap"); else await send("wrap", { address: WHYPE, abi: wethAbi, functionName: "deposit", value: wei - have });
        }
        const al = await client.readContract({ address: asset.address, abi: erc20Abi, functionName: "allowance", args: [address, m.pool] });
        if (al >= wei) skip("approve"); else await send("approve", { address: asset.address, abi: erc20Abi, functionName: "approve", args: [m.pool, wei] });
        await send("supply", { address: m.pool, abi: poolAbi, functionName: "supply", args: [asset.address, wei, address, 0] });
      }, undefined, { batch: true });
    } else {
      const all = isMax && p.debtUsd < 0.01;
      await tx.run([{ key: "withdraw", label: `Withdraw ${all ? "all" : qty.toLocaleString()} ${asset.symbol}` }, ...(native ? [{ key: "unwrap", label: "Unwrap to HYPE" }] : [])], async ({ send, client }) => {
        const before = native ? await client.readContract({ address: WHYPE, abi: erc20Abi, functionName: "balanceOf", args: [address] }) : 0n;
        await send("withdraw", { address: m.pool, abi: poolAbi, functionName: "withdraw", args: [asset.address, all ? maxUint256 : wei, address] });
        if (native) {
          const after = await client.readContract({ address: WHYPE, abi: erc20Abi, functionName: "balanceOf", args: [address] });
          await send("unwrap", { address: WHYPE, abi: wethAbi, functionName: "withdraw", args: [after - before] });
        }
      });
    }
  }

  const tab = (on: boolean): React.CSSProperties => ({ flex: 1, minHeight: 44, border: 0, borderRadius: 999, background: on ? "var(--navy)" : "transparent", color: on ? "var(--on-navy)" : "var(--ink-2)", fontWeight: 600, fontSize: 14, cursor: "pointer" });
  const fmt = (n: number) => n.toLocaleString(undefined, { maximumFractionDigits: n >= 100 ? 2 : 6 });

  return (
    <Sheet title={`Manage on ${m.name}`} onClose={onClose} locked={tx.running}>
      {!tx.steps.length && (
        <>
          <div role="tablist" style={{ display: "flex", gap: 4, padding: 4, background: "var(--surface-2)", borderRadius: 999 }}>
            {([["repay", "Repay"], ["add", "Add collateral"], ["withdraw", "Withdraw"]] as const).map(([k, l]) => (
              <button key={k} role="tab" aria-selected={mode === k} onClick={() => { setMode(k); setAmount(""); setIsMax(false); }} style={tab(mode === k)} disabled={k === "repay" && !p.borrowed.length}>{l}</button>
            ))}
          </div>
          {assets.length === 0 ? <Notice tone="warn">Nothing to {mode === "repay" ? "repay" : "withdraw"} here.</Notice> : (
            <>
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                {assets.map((a) => (
                  <button key={a.symbol} onClick={() => { setSym(a.symbol); setAmount(""); setIsMax(false); }} aria-pressed={a.symbol === sym}
                    style={{ minHeight: 40, padding: "0 14px", borderRadius: 999, border: 0, cursor: "pointer", fontWeight: 600, fontSize: 14, background: a.symbol === sym ? "var(--navy)" : "var(--surface)", color: a.symbol === sym ? "var(--on-navy)" : "var(--ink)", boxShadow: a.symbol === sym ? "none" : "inset 0 0 0 1px var(--line-2)" }}>{a.symbol}</button>
                ))}
              </div>
              <div style={{ background: "var(--surface-2)", borderRadius: 16, padding: "10px 14px", display: "flex", alignItems: "center", gap: 10 }}>
                <label htmlFor="mamt" style={{ position: "absolute", left: -9999 }}>Amount</label>
                <input id="mamt" inputMode="decimal" placeholder="0" value={isMax ? fmt(qty) : amount} onChange={(e) => { setIsMax(false); setAmount(e.target.value.replace(/[^0-9.]/g, "")); }} className="num" style={{ flexGrow: 1, minWidth: 0, border: 0, background: "transparent", fontSize: 26, fontWeight: 600, minHeight: 44, outline: "none", color: "var(--ink)" }} />
                <button onClick={() => setIsMax(true)} className="btn btn-ghost" style={{ minHeight: 36, padding: "0 12px", fontSize: 13 }}>Max</button>
              </div>
              <div className="num" style={{ display: "flex", justifyContent: "space-between", fontSize: 12, color: "var(--muted)", flexWrap: "wrap", gap: 6 }}>
                <span>{mode === "repay" ? "Debt" : "Supplied"}: {fmt(asset?.held ?? 0)} {sym}</span>
                {mode !== "withdraw" && <span>Wallet: {fmt(walletHas)} {sym}{walletHas < qty ? <> · <a href={`/app/swap?to=${sym === "USD₮0" ? "USDT0" : sym}`} style={{ color: "var(--aqua-deep)" }}>Swap for {sym}</a></> : null}</span>}
              </div>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", background: "var(--surface-2)", borderRadius: 14, padding: "10px 12px", fontSize: 14 }}>
                <span>Health factor</span>
                <span className="num" style={{ fontWeight: 600 }}>{p.healthFactor == null ? "∞" : p.healthFactor.toFixed(2)} → <span style={{ color: hfAfter == null || hfAfter >= 1.5 ? "var(--ok-fg)" : hfAfter >= 1.15 ? "var(--warn-fg)" : "var(--err-fg)" }}>{hfAfter == null ? "∞" : hfAfter.toFixed(2)}</span></span>
              </div>
            </>
          )}
        </>
      )}
      <StepList steps={tx.steps} />
      {tx.error && <Notice tone="error">{tx.error}</Notice>}
      {tx.done && <Notice tone="ok">Done. Your {m.name} position is updated.</Notice>}
      {tx.done ? (
        <button onClick={() => { onDone(); onClose(); }} className="btn btn-dark" style={{ minHeight: 50 }}>Close</button>
      ) : assets.length > 0 && (
        <button onClick={go} disabled={!!blocked || tx.running} className="btn btn-dark" style={{ minHeight: 50, opacity: blocked || tx.running ? 0.55 : 1 }}>
          {tx.running ? "Confirm in your wallet…" : blocked ?? (tx.error ? "Try again" : mode === "repay" ? "Repay" : mode === "add" ? "Add collateral" : "Withdraw")}
        </button>
      )}
      <p style={{ margin: 0, fontSize: 12, color: "var(--muted)", lineHeight: 1.5 }}>Health factor after the change is an estimate from live prices. Transactions go from your wallet straight to {m.name} on HyperEVM.</p>
    </Sheet>
  );
}
