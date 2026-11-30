"use client";
import { useState } from "react";
import { useAccount, usePublicClient } from "wagmi";
import { useQuery } from "@tanstack/react-query";
import { encodeAbiParameters, isAddress, keccak256, parseAbi } from "viem";
import { PORTFOLIO_TOKENS } from "@/lib/aave";
import { ADAPTIVE_IRM, morphoCreateAbi } from "@/lib/curator";
import { MORPHO, oracleAbi } from "@/lib/morpho";
import { pct } from "@/lib/format";
import { Notice, StepList } from "./Sheet";
import { useSteps } from "./useSteps";
import WalletButton from "./WalletButton";

type Info = { irmEnabled: boolean; lltvs: { lltv: number; enabled: boolean }[]; oracles: { oracle: `0x${string}`; implied: number | null; markets: number }[]; markets: { id: string; lltv: number; oracle: string; liquidityUsd: number }[]; risk: { coin: string; mid: number; safeLtv: number; liqThreshold: number } | null };
const decAbi = parseAbi(["function decimals() view returns (uint8)", "function symbol() view returns (string)"]);

/** Create a Morpho Blue market (permissionless): pick the pair, an oracle and an enabled LLTV, checked first. */
export default function CreateMarket() {
  const { address, isConnected } = useAccount();
  const client = usePublicClient();
  const tx = useSteps(undefined, "other");
  const toks = PORTFOLIO_TOKENS;
  const [loan, setLoan] = useState<string>(toks.find((t) => t.symbol === "USDC")!.address);
  const [coll, setColl] = useState<string>(toks.find((t) => t.symbol === "kHYPE")?.address ?? toks[0].address);
  const [oracle, setOracle] = useState("");
  const [lltv, setLltv] = useState(0.77);
  const info = useQuery({ queryKey: ["curate-market", loan, coll], enabled: isAddress(loan) && isAddress(coll) && loan !== coll, queryFn: async () => (await (await fetch(`/api/curate?view=market&loan=${loan}&collateral=${coll}`)).json()) as Info });
  const ora = oracle || info.data?.oracles[0]?.oracle || "";
  const check = useQuery({
    queryKey: ["oracle-check", ora, loan, coll],
    enabled: isAddress(ora) && !!client,
    queryFn: async () => {
      const [p, dl, dc, sl, sc] = await Promise.all([
        client!.readContract({ address: ora as `0x${string}`, abi: oracleAbi, functionName: "price" }),
        client!.readContract({ address: loan as `0x${string}`, abi: decAbi, functionName: "decimals" }),
        client!.readContract({ address: coll as `0x${string}`, abi: decAbi, functionName: "decimals" }),
        client!.readContract({ address: loan as `0x${string}`, abi: decAbi, functionName: "symbol" }),
        client!.readContract({ address: coll as `0x${string}`, abi: decAbi, functionName: "symbol" })
      ]);
      return { implied: Number(p) / 10 ** (36 + dl - dc), loanSym: sl, collSym: sc };
    }
  });
  const params = isAddress(ora) ? { loanToken: loan as `0x${string}`, collateralToken: coll as `0x${string}`, oracle: ora as `0x${string}`, irm: ADAPTIVE_IRM, lltv: BigInt(Math.round(lltv * 1e4)) * 10n ** 14n } : null;
  const id = params ? keccak256(encodeAbiParameters([{ type: "address" }, { type: "address" }, { type: "address" }, { type: "address" }, { type: "uint256" }], [params.loanToken, params.collateralToken, params.oracle, params.irm, params.lltv])) : null;
  const exists = info.data?.markets.some((m) => m.id.toLowerCase() === id?.toLowerCase());
  const r = info.data?.risk;
  const tooHigh = r && r.liqThreshold > 0 && lltv > r.liqThreshold;
  const enabled = info.data?.lltvs.find((x) => Math.abs(x.lltv - lltv) < 1e-6)?.enabled;
  const sel: React.CSSProperties = { padding: "9px 10px", borderRadius: 10, border: "1px solid var(--line)", background: "var(--surface)", color: "var(--ink)", fontSize: 14 };

  async function create() {
    if (!params) return;
    await tx.run([{ key: "c", label: "Create the market on Morpho" }], async ({ send }) => { await send("c", { address: MORPHO, abi: morphoCreateAbi, functionName: "createMarket", args: [params] }); });
  }

  return (
    <div className="card" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
        <label style={{ fontSize: 12, color: "var(--muted)", display: "flex", flexDirection: "column", gap: 4 }}>Collateral<select style={sel} value={coll} onChange={(e) => { setColl(e.target.value); setOracle(""); }}>{toks.map((t) => <option key={t.address} value={t.address}>{t.symbol}</option>)}</select></label>
        <label style={{ fontSize: 12, color: "var(--muted)", display: "flex", flexDirection: "column", gap: 4 }}>Loan asset<select style={sel} value={loan} onChange={(e) => { setLoan(e.target.value); setOracle(""); }}>{toks.map((t) => <option key={t.address} value={t.address}>{t.symbol}</option>)}</select></label>
      </div>
      <label style={{ fontSize: 12, color: "var(--muted)", display: "flex", flexDirection: "column", gap: 4 }}>Oracle (price of 1 collateral in the loan asset)
        <select style={sel} value={oracle} onChange={(e) => setOracle(e.target.value)}>
          {(info.data?.oracles ?? []).map((o) => <option key={o.oracle} value={o.oracle}>{o.oracle.slice(0, 10)}… · used by {o.markets} market{o.markets > 1 ? "s" : ""}{o.implied != null ? ` · ${o.implied.toPrecision(5)}` : ""}</option>)}
          <option value="">{info.data?.oracles.length ? "…or paste another below" : "No oracle in use for this pair: paste one below"}</option>
        </select>
        <input style={sel} placeholder="Oracle address 0x… (Morpho-compatible: price() scaled by 1e36)" value={oracle} onChange={(e) => setOracle(e.target.value.trim())} />
      </label>
      {check.data && <div className="num" style={{ fontSize: 13, color: "var(--ink-2)" }}>Oracle says 1 {check.data.collSym} = {check.data.implied.toPrecision(6)} {check.data.loanSym}{r ? ` · Hyperliquid ${r.coin} mid ${r.mid.toPrecision(6)}` : ""}</div>}
      {check.error && <Notice tone="error">That address does not answer price(): not a Morpho oracle.</Notice>}
      <label style={{ fontSize: 12, color: "var(--muted)", display: "flex", flexDirection: "column", gap: 4 }}>Liquidation LTV (LLTV)
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>{(info.data?.lltvs ?? []).map((x) => <button key={x.lltv} disabled={!x.enabled} onClick={() => setLltv(x.lltv)} aria-pressed={lltv === x.lltv} className={lltv === x.lltv ? "btn btn-dark" : "btn btn-ghost"} style={{ minHeight: 34, fontSize: 13, opacity: x.enabled ? 1 : 0.4 }}>{pct(x.lltv, 1)}</button>)}</div>
      </label>
      {r && <Notice tone={tooHigh ? "error" : "ok"}>Amphora&apos;s depth line for {r.coin}: safe LTV {pct(r.safeLtv, 0)}, liquidation no higher than {pct(r.liqThreshold, 0)}. {tooHigh ? `An LLTV of ${pct(lltv, 1)} is above it: liquidations could not sell into the book without big losses.` : `${pct(lltv, 1)} is within it.`}</Notice>}
      {exists && <Notice tone="warn">This exact market already exists. Supply to it instead.</Notice>}
      {info.data && !info.data.irmEnabled && <Notice tone="error">Morpho&apos;s AdaptiveCurveIrm is not enabled here.</Notice>}
      <Notice tone="warn">Markets are permanent and anyone can create one; nobody can change its oracle or LLTV later. A wrong oracle is the most common way new markets lose money. Lenders only come if a vault adds it.</Notice>
      <StepList steps={tx.steps} />
      {tx.error && <Notice tone="error">{tx.error}</Notice>}
      {tx.done && id && <Notice tone="ok">Market created: <a href={`https://app.morpho.org/hyperevm/market/${id}`} target="_blank" rel="noopener noreferrer" className="num">{id.slice(0, 12)}…</a></Notice>}
      {!isConnected ? <WalletButton /> : <button onClick={create} disabled={!params || exists || !enabled || !!check.error || tx.running || !address} className="btn btn-dark" style={{ minHeight: 50 }}>{!params ? "Pick an oracle" : exists ? "Already exists" : !enabled ? "LLTV not enabled" : tx.running ? "Confirm in your wallet…" : "Create market"}</button>}
    </div>
  );
}
