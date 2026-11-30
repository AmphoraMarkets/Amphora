"use client";
import { useEffect, useMemo, useState } from "react";
import { useAccount, useWalletClient } from "wagmi";
import { useQuery } from "@tanstack/react-query";
import { ExchangeClient, HttpTransport, InfoClient } from "@nktkas/hyperliquid";
import { formatPrice, formatSize } from "@nktkas/hyperliquid/utils";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { usd } from "@/lib/format";
import { Notice } from "./Sheet";
import WalletButton from "./WalletButton";
import { track } from "./track";

const transport = new HttpTransport();
const info = new InfoClient({ transport });
const SLIPPAGE = 0.01;

type Market = { perpAsset: number; perpSz: number; spotAsset: number; spotCoin: string; spotSz: number };

export async function loadMarket(): Promise<Market> {
  const [meta, spot] = await Promise.all([info.meta(), info.spotMeta()]);
  const perpAsset = meta.universe.findIndex((u) => u.name === "HYPE");
  const hype = spot.tokens.find((t) => t.name === "HYPE")!;
  const usdc = spot.tokens.find((t) => t.name === "USDC")!;
  const pair = spot.universe.find((u) => u.tokens[0] === hype.index && u.tokens[1] === usdc.index)!;
  return { perpAsset, perpSz: meta.universe[perpAsset].szDecimals, spotAsset: 10000 + pair.index, spotCoin: pair.name, spotSz: hype.szDecimals };
}

/** The agent key lives only in this browser. It can place orders for the user but can never withdraw. */
export function useAgent(user?: string) {
  const [key, setKey] = useState<`0x${string}` | null>(null);
  useEffect(() => {
    if (!user) return;
    const k = `amphora-agent-${user.toLowerCase()}`;
    try {
      let v = localStorage.getItem(k) as `0x${string}` | null;
      if (!v) { v = generatePrivateKey(); localStorage.setItem(k, v); }
      setKey(v);
    } catch { setKey(generatePrivateKey()); }
  }, [user]);
  return useMemo(() => (key ? privateKeyToAccount(key) : null), [key]);
}

/**
 * Opens and closes the HYPE delta-neutral hedge on Hyperliquid from the user's own account:
 * buy spot HYPE and short the same size on the perp in one request, both as IOC orders with 1% slippage.
 */
export default function HedgeExecutor({ sizeUsd }: { sizeUsd: number }) {
  const { address, isConnected } = useAccount();
  const { data: walletClient } = useWalletClient();
  const agent = useAgent(address);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ tone: "ok" | "error" | "warn"; text: string } | null>(null);
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  const market = useQuery({ queryKey: ["hl-market"], queryFn: loadMarket, staleTime: 3600_000 });
  const state = useQuery({
    queryKey: ["hl-state", address, agent?.address],
    enabled: !!address && !!agent,
    refetchInterval: 10_000,
    queryFn: async () => {
      const [spot, perp, agents, mids] = await Promise.all([
        info.spotClearinghouseState({ user: address! }),
        info.clearinghouseState({ user: address! }),
        info.extraAgents({ user: address! }),
        info.allMids()
      ]);
      const bal = (c: string) => { const b = spot.balances.find((x) => x.coin === c); return b ? Number(b.total) - Number(b.hold) : 0; };
      const pos = perp.assetPositions.find((p) => p.position.coin === "HYPE")?.position;
      return {
        spotUsdc: bal("USDC"), spotHype: bal("HYPE"), perpFree: Number(perp.withdrawable), short: pos ? -Math.min(0, Number(pos.szi)) : 0,
        approved: agents.some((a) => a.address.toLowerCase() === agent!.address.toLowerCase() && (a.validUntil == null || a.validUntil > Date.now())),
        mid: Number(mids.HYPE)
      };
    }
  });

  if (!mounted) return null;
  if (!isConnected) return <div style={{ display: "flex", justifyContent: "center" }}><WalletButton /></div>;
  const s = state.data, m = market.data;
  const leg = sizeUsd / 2;
  const needSpot = Math.max(0, leg - (s?.spotUsdc ?? 0));
  const needPerp = Math.max(0, leg - (s?.perpFree ?? 0));
  const hedged = s ? Math.min(s.spotHype, s.short) : 0;

  const user = () => new ExchangeClient({ transport, wallet: walletClient! });
  const bot = () => new ExchangeClient({ transport, wallet: agent! });
  const fail = (e: unknown) => setMsg({ tone: "error", text: /reject|denied/i.test(String(e)) ? "You rejected the request in your wallet." : String((e as Error)?.message ?? e).slice(0, 220) });

  async function approve() {
    if (!walletClient || !agent) return;
    setBusy("approve"); setMsg(null);
    try { await user().approveAgent({ agentAddress: agent.address, agentName: "Amphora" }); await state.refetch(); setMsg({ tone: "ok", text: "One-click trading is on for this browser." }); }
    catch (e) { fail(e); } finally { setBusy(null); }
  }
  async function move(amount: number, toPerp: boolean) {
    if (!walletClient) return;
    setBusy("move"); setMsg(null);
    try { await user().usdClassTransfer({ amount: amount.toFixed(2), toPerp }); await state.refetch(); }
    catch (e) { fail(e); } finally { setBusy(null); }
  }
  type Status = { filled?: { totalSz: string; avgPx: string }; error?: string; resting?: unknown };
  function report(statuses: Status[], label: [string, string]) {
    const parts = statuses.map((st, i) => st.filled ? `${label[i]}: ${st.filled.totalSz} HYPE at ${usd(Number(st.filled.avgPx))}` : `${label[i]}: ${st.error ?? "not filled"}`);
    const sizes = statuses.map((st) => Number(st.filled?.totalSz ?? 0));
    const even = Math.abs(sizes[0] - sizes[1]) <= Math.max(sizes[0], sizes[1]) * 0.02;
    setMsg({ tone: statuses.every((x) => x.filled) && even ? "ok" : "warn", text: parts.join(" · ") + (even ? "" : ". Legs are uneven; check your positions on Hyperliquid.") });
  }
  async function open() {
    if (!agent || !m || !s) return;
    setBusy("open"); setMsg(null);
    try {
      const sz = formatSize(leg / s.mid, Math.min(m.spotSz, m.perpSz));
      const r = await bot().order({ grouping: "na", orders: [
        { a: m.spotAsset, b: true, p: formatPrice(s.mid * (1 + SLIPPAGE), m.spotSz, "spot"), s: sz, r: false, t: { limit: { tif: "Ioc" } } },
        { a: m.perpAsset, b: false, p: formatPrice(s.mid * (1 - SLIPPAGE), m.perpSz, "perp"), s: sz, r: false, t: { limit: { tif: "Ioc" } } }
      ] });
      report(r.response.data.statuses as Status[], ["Spot buy", "Perp short"]);
      track({ type: "tx", address, feature: "hedge", usd: leg * 2 });
      await state.refetch();
    } catch (e) { fail(e); } finally { setBusy(null); }
  }
  async function close() {
    if (!agent || !m || !s || hedged <= 0) return;
    setBusy("close"); setMsg(null);
    try {
      const sz = formatSize(hedged, Math.min(m.spotSz, m.perpSz));
      const r = await bot().order({ grouping: "na", orders: [
        { a: m.spotAsset, b: false, p: formatPrice(s.mid * (1 - SLIPPAGE), m.spotSz, "spot"), s: sz, r: false, t: { limit: { tif: "Ioc" } } },
        { a: m.perpAsset, b: true, p: formatPrice(s.mid * (1 + SLIPPAGE), m.perpSz, "perp"), s: sz, r: true, t: { limit: { tif: "Ioc" } } }
      ] });
      report(r.response.data.statuses as Status[], ["Spot sell", "Perp buy-back"]);
      await state.refetch();
    } catch (e) { fail(e); } finally { setBusy(null); }
  }

  const row = (l: string, v: string, warn?: boolean) => <div className="num" style={{ display: "flex", justifyContent: "space-between", fontSize: 13, color: warn ? "var(--err-fg)" : "var(--ink-2)" }}><span style={{ fontFamily: "var(--font-sans)" }}>{l}</span><span>{v}</span></div>;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      {state.isLoading || !s ? <div className="shim" style={{ height: 50, borderRadius: 14 }} /> : (
        <div style={{ background: "var(--surface-2)", borderRadius: 14, padding: "10px 12px", display: "flex", flexDirection: "column", gap: 4 }}>
          {row("Spot USDC on Hyperliquid", `${usd(s.spotUsdc)} / ${usd(leg)} needed`, needSpot > 0.5)}
          {row("Perp margin free", `${usd(s.perpFree)} / ${usd(leg)} needed`, needPerp > 0.5)}
          {hedged > 0 && row("Hedge open now", `${hedged.toFixed(2)} HYPE spot + short`)}
        </div>
      )}
      {s && !s.approved ? (
        <>
          <button onClick={approve} disabled={!!busy || !walletClient} className="btn btn-dark" style={{ minHeight: 50 }}>{busy === "approve" ? "Sign in your wallet…" : "Enable one-click trading"}</button>
          <p style={{ margin: 0, fontSize: 12, lineHeight: 1.5, color: "var(--muted)" }}>Your wallet approves a trading key that is stored only in this browser. It can place and cancel orders on your Hyperliquid account but can never withdraw funds. You can revoke it on Hyperliquid at any time.</p>
        </>
      ) : s && (
        <>
          {needSpot > 0.5 && s.perpFree - leg >= needSpot && <button onClick={() => move(Math.ceil(needSpot), false)} disabled={!!busy} className="btn btn-ghost" style={{ minHeight: 46 }}>{busy === "move" ? "Sign in your wallet…" : `Move ${usd(Math.ceil(needSpot))} perp → spot`}</button>}
          {needPerp > 0.5 && s.spotUsdc - leg >= needPerp && <button onClick={() => move(Math.ceil(needPerp), true)} disabled={!!busy} className="btn btn-ghost" style={{ minHeight: 46 }}>{busy === "move" ? "Sign in your wallet…" : `Move ${usd(Math.ceil(needPerp))} spot → perp`}</button>}
          {needSpot + needPerp > 1 && !(s.perpFree - leg >= needSpot && s.spotUsdc - leg >= needPerp) && s.spotUsdc + s.perpFree < sizeUsd && <Notice tone="warn">Deposit about {usd(sizeUsd - s.spotUsdc - s.perpFree)} more USDC to Hyperliquid, or lower the size.</Notice>}
          <button onClick={open} disabled={!!busy || needSpot > 0.5 || needPerp > 0.5 || sizeUsd < 20 || !m} className="btn btn-dark" style={{ minHeight: 50, opacity: needSpot > 0.5 || needPerp > 0.5 ? 0.55 : 1 }}>{busy === "open" ? "Placing both legs…" : `Open hedge · ${usd(leg)} each leg`}</button>
          {hedged > 0 && <button onClick={close} disabled={!!busy} className="btn btn-ghost" style={{ minHeight: 46 }}>{busy === "close" ? "Closing…" : `Close hedge (${hedged.toFixed(2)} HYPE)`}</button>}
        </>
      )}
      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
    </div>
  );
}
