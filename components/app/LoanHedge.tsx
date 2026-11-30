"use client";
import { useMemo, useState } from "react";
import { useAccount, useWalletClient } from "wagmi";
import { useQuery } from "@tanstack/react-query";
import { ExchangeClient, HttpTransport, InfoClient } from "@nktkas/hyperliquid";
import { formatPrice, formatSize } from "@nktkas/hyperliquid/utils";
import type { LenderPosition } from "@/lib/aave";
import type { FelixTrove } from "@/lib/felix";
import type { MorphoPosition } from "@/lib/morpho";
import { hypeExposure } from "@/lib/hypeExposure";
import { usd } from "@/lib/format";
import { loadMarket, useAgent } from "./HedgeExecutor";
import { Notice, Sheet } from "./Sheet";
import { track } from "./track";

const transport = new HttpTransport();
const info = new InfoClient({ transport });
const SLIPPAGE = 0.01;
const LEVERAGES = [2, 3, 5] as const;

/**
 * Hedge a loan's HYPE collateral with a HYPE perp short on Hyperliquid, from the user's own account. The short is
 * sized to the HYPE-linked collateral across lenders (or a chosen share of it), so a HYPE drop hurts the loan but pays
 * on the short. Orders go out as IOC with a 1% limit through a browser-only trading key that cannot withdraw.
 */
export default function LoanHedge({ loans, onClose }: { loans: { positions?: LenderPosition[]; morpho?: MorphoPosition[]; felix?: FelixTrove[] }; onClose: () => void }) {
  const { address } = useAccount();
  const { data: walletClient } = useWalletClient();
  const agent = useAgent(address);
  const [share, setShare] = useState(100);
  const [lev, setLev] = useState<(typeof LEVERAGES)[number]>(3);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ tone: "ok" | "error" | "warn"; text: string } | null>(null);
  const market = useQuery({ queryKey: ["hl-market"], queryFn: loadMarket, staleTime: 3600_000 });
  const st = useQuery({
    queryKey: ["hl-loan-hedge", address, agent?.address],
    enabled: !!address && !!agent,
    refetchInterval: 10_000,
    queryFn: async () => {
      const [perp, agents, mids] = await Promise.all([info.clearinghouseState({ user: address! }), info.extraAgents({ user: address! }), info.allMids()]);
      const pos = perp.assetPositions.find((p) => p.position.coin === "HYPE")?.position;
      return {
        free: Number(perp.withdrawable), short: pos ? -Math.min(0, Number(pos.szi)) : 0, long: pos ? Math.max(0, Number(pos.szi)) : 0,
        liqPx: pos?.liquidationPx ? Number(pos.liquidationPx) : null,
        approved: agents.some((a) => a.address.toLowerCase() === agent!.address.toLowerCase() && (a.validUntil == null || a.validUntil > Date.now())),
        mid: Number(mids.HYPE)
      };
    }
  });
  const s = st.data, m = market.data;
  const exp = useMemo(() => hypeExposure(loans, s?.mid ?? 0), [loans, s?.mid]);
  const target = (exp.hype * share) / 100;
  const delta = s ? target - s.short : 0; // > 0: add short, < 0: buy back
  const addUsd = Math.max(0, delta) * (s?.mid ?? 0);
  const margin = addUsd / lev;
  const short = (sz: number) => sz * (s?.mid ?? 0);

  const bot = () => new ExchangeClient({ transport, wallet: agent! });
  const fail = (e: unknown) => setMsg({ tone: "error", text: /reject|denied/i.test(String(e)) ? "You rejected the request in your wallet." : String((e as Error)?.message ?? e).slice(0, 220) });
  type Status = { filled?: { totalSz: string; avgPx: string }; error?: string };

  async function approve() {
    if (!walletClient || !agent) return;
    setBusy("approve"); setMsg(null);
    try { await new ExchangeClient({ transport, wallet: walletClient }).approveAgent({ agentAddress: agent.address, agentName: "Amphora" }); await st.refetch(); }
    catch (e) { fail(e); } finally { setBusy(null); }
  }
  async function adjust(sz: number, sell: boolean) {
    if (!agent || !m || !s || sz <= 0) return;
    setBusy(sell ? "open" : "close"); setMsg(null);
    try {
      if (sell) await bot().updateLeverage({ asset: m.perpAsset, isCross: true, leverage: lev });
      const r = await bot().order({ grouping: "na", orders: [
        { a: m.perpAsset, b: !sell, p: formatPrice(s.mid * (sell ? 1 - SLIPPAGE : 1 + SLIPPAGE), m.perpSz, "perp"), s: formatSize(sz, m.perpSz), r: !sell, t: { limit: { tif: "Ioc" } } }
      ] });
      const x = (r.response.data.statuses as Status[])[0];
      setMsg(x?.filled ? { tone: "ok", text: `${sell ? "Shorted" : "Bought back"} ${x.filled.totalSz} HYPE at ${usd(Number(x.filled.avgPx))}.` } : { tone: "warn", text: x?.error ?? "Not filled; try again." });
      if (x?.filled) track({ type: "tx", address, feature: "loan-hedge", usd: Number(x.filled.totalSz) * Number(x.filled.avgPx) });
      await st.refetch();
    } catch (e) { fail(e); } finally { setBusy(null); }
  }

  const row = (l: string, v: string, warn?: boolean) => <div className="num" style={{ display: "flex", justifyContent: "space-between", fontSize: 13, color: warn ? "var(--err-fg)" : "var(--ink-2)" }}><span style={{ fontFamily: "var(--font-sans)" }}>{l}</span><span>{v}</span></div>;

  return (
    <Sheet title="Hedge your loans' HYPE" onClose={onClose} locked={!!busy}>
      {!exp.lines.length ? <Notice tone="warn">None of your loans uses HYPE or a HYPE staking token as collateral.</Notice> : (
        <>
          <div style={{ background: "var(--surface-2)", borderRadius: 14, padding: "10px 12px", display: "flex", flexDirection: "column", gap: 4 }}>
            {exp.lines.map((l) => row(`${l.symbol} on ${l.venue}`, usd(l.usd)))}
            {row("HYPE exposure", `${exp.hype.toFixed(2)} HYPE · ${usd(exp.usd)}`)}
            {s && row("HYPE short on Hyperliquid now", `${s.short.toFixed(2)} HYPE · ${usd(short(s.short))}`)}
            {s?.long ? row("You are long HYPE perp", `${s.long.toFixed(2)} HYPE`, true) : null}
            {s?.liqPx && s.short > 0 ? row("Short liquidation price", usd(s.liqPx)) : null}
          </div>
          <div>
            <div className="label" style={{ marginBottom: 6 }}>Hedge {share}% of the exposure</div>
            <input type="range" min={10} max={100} step={10} value={share} onChange={(e) => setShare(Number(e.target.value))} style={{ width: "100%" }} aria-label="Share of exposure to hedge" />
          </div>
          <div style={{ display: "flex", gap: 6 }}>
            {LEVERAGES.map((l) => <button key={l} onClick={() => setLev(l)} aria-pressed={lev === l} className={lev === l ? "btn btn-dark" : "btn btn-ghost"} style={{ minHeight: 38, flex: 1, fontSize: 13 }}>{l}x cross</button>)}
          </div>
          {s && !s.approved ? (
            <>
              <button onClick={approve} disabled={!!busy || !walletClient} className="btn btn-dark" style={{ minHeight: 50 }}>{busy === "approve" ? "Sign in your wallet…" : "Enable one-click trading"}</button>
              <p style={{ margin: 0, fontSize: 12, lineHeight: 1.5, color: "var(--muted)" }}>Your wallet approves a trading key kept only in this browser. It can place orders on your Hyperliquid account but never withdraw.</p>
            </>
          ) : s && (
            <>
              {delta > 0.01 && margin > s.free && <Notice tone="warn">About {usd(margin)} of free perp margin is needed at {lev}x; you have {usd(s.free)}. Deposit USDC to Hyperliquid or pick a higher leverage.</Notice>}
              {delta > 0.01 && <button onClick={() => adjust(delta, true)} disabled={!!busy || margin > s.free || !m || addUsd < 10} className="btn btn-dark" style={{ minHeight: 50, opacity: margin > s.free ? 0.55 : 1 }}>{busy === "open" ? "Placing the short…" : `Short ${delta.toFixed(2)} HYPE · ${usd(addUsd)}`}</button>}
              {delta < -0.01 && <button onClick={() => adjust(-delta, false)} disabled={!!busy} className="btn btn-dark" style={{ minHeight: 50 }}>{busy === "close" ? "Buying back…" : `Reduce short by ${(-delta).toFixed(2)} HYPE`}</button>}
              {Math.abs(delta) <= 0.01 && <Notice tone="ok">Hedged at {share}% of your HYPE collateral.</Notice>}
              {s.short > 0 && <button onClick={() => adjust(s.short, false)} disabled={!!busy} className="btn btn-ghost" style={{ minHeight: 46 }}>Remove the whole hedge</button>}
            </>
          )}
          <Notice tone="warn">The short makes money when HYPE falls, offsetting the loss on your collateral, and loses when HYPE rises. It has its own liquidation price on Hyperliquid and pays or earns funding. Re-size it when your loans change.</Notice>
        </>
      )}
      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
    </Sheet>
  );
}
