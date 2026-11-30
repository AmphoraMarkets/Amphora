"use client";
import { useEffect, useState } from "react";
import { useAccount } from "wagmi";
import { useQuery } from "@tanstack/react-query";
import { decodeEventLog, keccak256, toHex } from "viem";
import { BORROW_TOKENS } from "@/lib/aave";
import { METAMORPHO_FACTORY, factoryAbi, metaMorphoAbi, vaultAdminAbi, type Plan } from "@/lib/curator";
import { toParams } from "@/lib/morpho";
import { pct, usd } from "@/lib/format";
import { Notice, StepList } from "./Sheet";
import { useSteps } from "./useSteps";
import WalletButton from "./WalletButton";

const KEY = "amphora-my-vaults";

/**
 * Create a MetaMorpho V1.1 vault through Morpho's factory and set it up with Amphora's curation rules in one guided
 * run: caps sized from order-book depth for graded markets (A/B only), a supply queue by rate, an optional fee, then a
 * timelock so later changes are announced in advance. The wallet that signs owns and curates the vault.
 */
export default function CreateVault() {
  const { address, isConnected } = useAccount();
  const tx = useSteps(undefined, "other");
  const assets = Object.values(BORROW_TOKENS);
  const [asset, setAsset] = useState(assets[0].address);
  const [name, setName] = useState("My USDC Vault");
  const [symbol, setSymbol] = useState("myUSDC");
  const [fee, setFee] = useState(10);
  const [timelock, setTimelock] = useState(3);
  const [size, setSize] = useState(250_000);
  const [made, setMade] = useState<string | null>(null);
  const [mine, setMine] = useState<string[]>([]);
  useEffect(() => { try { setMine(JSON.parse(localStorage.getItem(KEY) ?? "[]")); } catch { /* ignore */ } }, []);
  const plan = useQuery({ queryKey: ["curate-plan", asset, size], queryFn: async () => (await (await fetch(`/api/curate?view=plan&asset=${asset}&size=${size}`)).json()) as Plan, staleTime: 300_000 });
  const tok = assets.find((a) => a.address === asset)!;
  const [off, setOff] = useState<Set<string>>(new Set());
  const rows = (plan.data?.rows ?? []).filter((r) => !off.has(r.market.id));

  async function go() {
    if (!address || !rows.length) return;
    const steps = [
      { key: "create", label: `Create ${name} (${symbol}) via Morpho's factory` },
      ...(fee > 0 ? [{ key: "rcpt", label: "Fee goes to your wallet" }, { key: "fee", label: `Set the performance fee to ${fee}%` }] : []),
      ...rows.flatMap((r, i) => [{ key: `s${i}`, label: `Cap ${r.market.collateral.symbol}/${r.market.loan.symbol} ${pct(r.market.lltv, 0)} at ${usd(r.capUsd, true)}` }, { key: `a${i}`, label: `Accept that cap` }]),
      { key: "queue", label: "Set the supply queue (best rate first)" },
      { key: "tl", label: `Set a ${timelock}-day timelock` }
    ];
    await tx.run(steps, async ({ client, send }) => {
      const salt = keccak256(toHex(`${address}-${Date.now()}`));
      const hash = await send("create", { address: METAMORPHO_FACTORY, abi: factoryAbi, functionName: "createMetaMorpho", args: [address, 0n, asset, name, symbol, salt] });
      const rc = await client.waitForTransactionReceipt({ hash });
      let vault: `0x${string}` | null = null;
      for (const l of rc.logs) { try { const e = decodeEventLog({ abi: factoryAbi, data: l.data, topics: l.topics }); if (e.eventName === "CreateMetaMorpho") vault = e.args.metaMorpho; } catch { /* other log */ } }
      if (!vault) throw new Error("Vault address not found in the receipt");
      setMade(vault);
      const list = [...new Set([vault, ...mine])].slice(0, 20); setMine(list); try { localStorage.setItem(KEY, JSON.stringify(list)); } catch { /* ignore */ }
      if (fee > 0) {
        await send("rcpt", { address: vault, abi: vaultAdminAbi, functionName: "setFeeRecipient", args: [address] });
        await send("fee", { address: vault, abi: vaultAdminAbi, functionName: "setFee", args: [BigInt(fee) * 10n ** 16n] });
      }
      for (const [i, r] of rows.entries()) {
        const cap = BigInt(Math.floor((r.capUsd / Math.max(1e-9, r.market.loan.priceUsd || 1)) * 10 ** r.market.loan.decimals));
        await send(`s${i}`, { address: vault, abi: metaMorphoAbi, functionName: "submitCap", args: [toParams(r.market.params), cap] });
        await send(`a${i}`, { address: vault, abi: metaMorphoAbi, functionName: "acceptCap", args: [toParams(r.market.params)] });
      }
      await send("queue", { address: vault, abi: metaMorphoAbi, functionName: "setSupplyQueue", args: [[...rows].sort((a, b) => b.supplyApy - a.supplyApy).map((r) => r.market.id as `0x${string}`)] });
      await send("tl", { address: vault, abi: vaultAdminAbi, functionName: "submitTimelock", args: [BigInt(timelock * 86400)] });
    });
  }
  const inp: React.CSSProperties = { padding: "9px 10px", borderRadius: 10, border: "1px solid var(--line)", background: "var(--surface)", color: "var(--ink)", fontSize: 14, width: "100%" };

  return (
    <div className="card" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 8 }}>
        <label style={{ fontSize: 12, color: "var(--muted)", display: "flex", flexDirection: "column", gap: 4 }}>Asset<select style={inp} value={asset} onChange={(e) => { setAsset(e.target.value as `0x${string}`); const s = assets.find((a) => a.address === e.target.value)!.symbol.replace("₮", "T"); setName(`My ${s} Vault`); setSymbol(`my${s}`); }}>{assets.map((a) => <option key={a.address} value={a.address}>{a.symbol}</option>)}</select></label>
        <label style={{ fontSize: 12, color: "var(--muted)", display: "flex", flexDirection: "column", gap: 4 }}>Name<input style={inp} value={name} onChange={(e) => setName(e.target.value.slice(0, 40))} /></label>
        <label style={{ fontSize: 12, color: "var(--muted)", display: "flex", flexDirection: "column", gap: 4 }}>Symbol<input style={inp} value={symbol} onChange={(e) => setSymbol(e.target.value.replace(/\s/g, "").slice(0, 12))} /></label>
        <label style={{ fontSize: 12, color: "var(--muted)", display: "flex", flexDirection: "column", gap: 4 }}>Fee %<input style={inp} type="number" min={0} max={25} value={fee} onChange={(e) => setFee(Math.min(25, Math.max(0, Number(e.target.value))))} /></label>
        <label style={{ fontSize: 12, color: "var(--muted)", display: "flex", flexDirection: "column", gap: 4 }}>Timelock (days)<input style={inp} type="number" min={1} max={14} value={timelock} onChange={(e) => setTimelock(Math.min(14, Math.max(1, Number(e.target.value))))} /></label>
        <label style={{ fontSize: 12, color: "var(--muted)", display: "flex", flexDirection: "column", gap: 4 }}>Expected size ({tok.symbol})<input style={inp} type="number" min={10000} step={10000} value={size} onChange={(e) => setSize(Math.max(10_000, Number(e.target.value)))} /></label>
      </div>
      <div className="label">Markets and caps (Amphora&apos;s rules: grade A/B only, caps from order-book depth)</div>
      {plan.isLoading && <div className="shim" style={{ height: 120, borderRadius: 12 }} />}
      {(plan.data?.rows ?? []).map((r) => (
        <label key={r.market.id} style={{ display: "flex", alignItems: "center", gap: 10, background: "var(--surface-2)", borderRadius: 12, padding: "8px 12px", fontSize: 13 }}>
          <input type="checkbox" checked={!off.has(r.market.id)} onChange={(e) => { const n = new Set(off); if (e.target.checked) n.delete(r.market.id); else n.add(r.market.id); setOff(n); }} />
          <span style={{ flex: 1 }}><b>{r.market.collateral.symbol}/{r.market.loan.symbol} {pct(r.market.lltv, 0)}</b> · grade {r.grade}<span style={{ display: "block", fontSize: 12, color: "var(--muted)" }}>cap {usd(r.capUsd, true)} · {r.reason}</span></span>
          <span className="num">{pct(r.supplyApy / 100, 2)}</span>
        </label>
      ))}
      {plan.data && !plan.data.rows.length && <Notice tone="warn">No {tok.symbol} market passes Amphora&apos;s rules today.</Notice>}
      <Notice tone="warn">You become the vault&apos;s owner and curator: you set caps and where deposits go, and you answer to depositors. Created with no timelock so it can be set up now; the last step adds a {timelock}-day timelock so later cap increases are announced before they apply. About {rows.length * 2 + 4 + (fee > 0 ? 2 : 0)} signatures.</Notice>
      <StepList steps={tx.steps} />
      {tx.error && <Notice tone="error">{tx.error}</Notice>}
      {made && tx.done && <Notice tone="ok">Vault live: <a href={`https://app.morpho.org/hyperevm/vault/${made}`} target="_blank" rel="noopener noreferrer" className="num">{made}</a>. Share it, or deposit from Earn.</Notice>}
      {!isConnected ? <WalletButton /> : <button onClick={go} disabled={!rows.length || tx.running || !name || !symbol} className="btn btn-dark" style={{ minHeight: 50 }}>{tx.running ? "Confirm in your wallet…" : `Create vault · ${rows.length} market${rows.length === 1 ? "" : "s"}`}</button>}
      {!!mine.length && <div style={{ fontSize: 13, color: "var(--muted)" }}>Your vaults: {mine.map((v) => <a key={v} href={`https://app.morpho.org/hyperevm/vault/${v}`} target="_blank" rel="noopener noreferrer" className="num" style={{ marginRight: 8 }}>{v.slice(0, 8)}…</a>)}</div>}
    </div>
  );
}
