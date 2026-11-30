"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useAccount } from "wagmi";
import { useQuery } from "@tanstack/react-query";
import { PageTitle, Skeleton } from "@/components/app/ui";
import WalletButton from "@/components/app/WalletButton";
import { readActivity, type Activity } from "@/components/app/activity";
import { Icon } from "@/components/Icon";
import type { HlSummary, LendingHistory } from "@/lib/historyData";
import { usd } from "@/lib/format";
import { downloadCsv } from "@/lib/csv";

const signed = (n: number) => `${n >= 0 ? "+" : "−"}${usd(Math.abs(n))}`;
const tone = (n: number) => (n > 0 ? "var(--ok-fg)" : n < 0 ? "var(--err-fg)" : "var(--ink)");
const when = (t: number) => new Date(t).toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
const EXPLORER: Record<number, string> = { 999: "https://hyperevmscan.io/tx/", 99901: "https://elysium.kinetiq.xyz/explorer/tx/" };

function Card({ label, value, color, sub }: { label: string; value: string; color?: string; sub?: string }) {
  return (
    <div className="card" style={{ padding: "12px 14px" }}>
      <div style={{ fontSize: 12, color: "var(--muted)" }}>{label}</div>
      <div className="num" style={{ fontSize: 22, fontWeight: 600, color }}>{value}</div>
      {sub && <div style={{ fontSize: 11, color: "var(--muted)" }}>{sub}</div>}
    </div>
  );
}

export default function HistoryPage() {
  const { address, isConnected } = useAccount();
  const [mounted, setMounted] = useState(false);
  const [days, setDays] = useState(30);
  const [activity, setActivity] = useState<Activity[]>([]);
  useEffect(() => setMounted(true), []);
  useEffect(() => { if (address) setActivity(readActivity(address)); }, [address]);
  const q = useQuery({
    queryKey: ["history", address, days],
    enabled: !!address,
    queryFn: async () => (await (await fetch(`/api/history-account?user=${address}&days=${days}`)).json()) as { hl: HlSummary | { error: string }; lending: LendingHistory }
  });
  // Actions Amphora's keepers took for this wallet (auto-protect, stops, auto-refinance…), merged with what it signed.
  const auto = useQuery({
    queryKey: ["keeper-log", address],
    enabled: !!address,
    queryFn: async () => ((await (await fetch(`/api/keeper-log?user=${address}`)).json()) as { actions?: { at: number; action: string; hash?: string }[] }).actions ?? []
  });
  const rows = [
    ...activity.map((a) => ({ ...a, auto: false })),
    ...(auto.data ?? []).filter((x) => x.hash).map((x) => ({ hash: x.hash!, label: x.action, time: x.at, chainId: 999, auto: true }))
  ].sort((a, b) => b.time - a.time);
  const hl = q.data && !("error" in q.data.hl) ? q.data.hl : null;
  const lend = q.data?.lending;

  if (!mounted) return null;
  if (!isConnected) return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <PageTitle title="History" sub="Your PnL, funding, interest and every transaction you signed through Amphora." />
      <Link prefetch={false} href="/app/report" className="btn btn-ghost" style={{ alignSelf: "flex-start", minHeight: 40, padding: "0 14px", fontSize: 14 }}>Yearly report (CSV / PDF) →</Link>
      <div className="card" style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 12 }}><div style={{ fontSize: 14, color: "var(--ink-2)" }}>Connect a wallet to see its history.</div><WalletButton /></div>
    </div>
  );

  const total = hl ? hl.realizedPnl + hl.funding - hl.fees + (lend?.interestEarnedUsd ?? 0) - (lend?.interestPaidUsd ?? 0) : 0;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <PageTitle title="History" sub="Your PnL, funding, interest and every transaction you signed through Amphora." />
      <Link prefetch={false} href="/app/report" className="btn btn-ghost" style={{ alignSelf: "flex-start", minHeight: 40, padding: "0 14px", fontSize: 14 }}>Yearly report (CSV / PDF) →</Link>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
      <div role="radiogroup" aria-label="Period" style={{ display: "flex", gap: 6 }}>
        {[7, 30, 90].map((d) => <button key={d} role="radio" aria-checked={days === d} onClick={() => setDays(d)} style={{ minHeight: 40, padding: "0 16px", borderRadius: 999, border: 0, cursor: "pointer", fontWeight: 600, fontSize: 14, background: days === d ? "var(--navy)" : "var(--surface)", color: days === d ? "var(--on-navy)" : "var(--ink)", boxShadow: days === d ? "none" : "inset 0 0 0 1px var(--line-2)" }}>{d} days</button>)}
      </div>
      {hl && <a href={`/s?t=pnl&user=${address}&days=${days}`} className="btn btn-ghost" style={{ minHeight: 40, padding: "0 14px", fontSize: 14, marginLeft: "auto" }}>Share result</a>}
      </div>

      {q.isLoading ? <Skeleton h={120} /> : (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 10 }}>
          <Card label="Net result" value={signed(total)} color={tone(total)} sub={`last ${days} days`} />
          <Card label="Realized trading PnL" value={hl ? signed(hl.realizedPnl) : "—"} color={tone(hl?.realizedPnl ?? 0)} />
          <Card label="Funding" value={hl ? signed(hl.funding) : "—"} color={tone(hl?.funding ?? 0)} sub="+ means you were paid" />
          <Card label="Trading fees" value={hl ? signed(-hl.fees) : "—"} color={tone(-(hl?.fees ?? 0))} />
          <Card label="Lending interest" value={lend?.enabled ? signed(lend.interestEarnedUsd - lend.interestPaidUsd) : "—"} color={tone((lend?.interestEarnedUsd ?? 0) - (lend?.interestPaidUsd ?? 0))} sub={lend?.enabled ? `earned ${usd(lend.interestEarnedUsd)} · paid ${usd(lend.interestPaidUsd)}` : "on-chain history not enabled"} />
          <Card label="Volume traded" value={hl ? usd(hl.volumeUsd, true) : "—"} sub={hl ? `${hl.fills.toLocaleString()} fills${hl.capped ? " (latest only)" : ""}` : undefined} />
        </div>
      )}

      {hl && hl.byCoin.length > 0 && (
        <div className="card" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <div className="label">Hyperliquid by market</div>
          {hl.byCoin.map((c) => (
            <div key={c.coin} className="num" style={{ display: "grid", gridTemplateColumns: "1.2fr 1fr 1fr 1fr", gap: 8, fontSize: 13, paddingTop: 8, borderTop: "1px solid var(--line)" }}>
              <span style={{ fontWeight: 600, fontFamily: "var(--font-sans)" }}>{c.coin}</span>
              <span style={{ color: tone(c.pnl) }}>{signed(c.pnl)}</span>
              <span style={{ color: tone(c.funding) }}>{signed(c.funding)}</span>
              <span style={{ color: "var(--muted)", textAlign: "right" }}>{usd(c.volume, true)}</span>
            </div>
          ))}
          <div style={{ display: "grid", gridTemplateColumns: "1.2fr 1fr 1fr 1fr", gap: 8, fontSize: 11, color: "var(--muted)" }}><span>Market</span><span>PnL</span><span>Funding</span><span style={{ textAlign: "right" }}>Volume</span></div>
        </div>
      )}

      <div className="card" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}><div className="label">Through Amphora</div>
          {rows.length > 0 ? <button onClick={() => downloadCsv(`amphora-activity-${new Date().toISOString().slice(0, 10)}.csv`, [["time_utc", "chain", "action", "by", "tx_hash", "explorer"], ...rows.map((a) => [new Date(a.time).toISOString(), a.chainId === 99901 ? "Elysium" : "HyperEVM", a.label, a.auto ? "automatic (Amphora keeper)" : "you", a.hash, `${EXPLORER[a.chainId] ?? EXPLORER[999]}${a.hash}`])])}
            style={{ border: 0, background: "transparent", color: "var(--aqua-deep)", fontWeight: 600, fontSize: 13, cursor: "pointer", minHeight: 36, display: "inline-flex", alignItems: "center", gap: 6 }}><Icon name="download" size={14} />CSV</button>
            : <span style={{ fontSize: 12, color: "var(--muted)" }}>this browser + automations</span>}</div>
        {rows.length === 0 && <div style={{ fontSize: 14, color: "var(--ink-2)" }}>Nothing yet. Borrows, repays, swaps, bridges and stakes you sign here, and anything your automations do, will show up in this list.</div>}
        {rows.slice(0, 40).map((a) => (
          <div key={a.hash} style={{ display: "flex", alignItems: "center", gap: 10, paddingTop: 8, borderTop: "1px solid var(--line)", fontSize: 14 }}>
            <span style={{ flexGrow: 1, minWidth: 0 }}>{a.label}{a.auto && <span className="pill" style={{ marginLeft: 8, fontSize: 11, padding: "2px 8px", background: "var(--surface-2)", color: "var(--ink-2)" }}>Automatic</span>}<div style={{ fontSize: 12, color: "var(--muted)" }}>{when(a.time)} · {a.chainId === 99901 ? "Elysium" : "HyperEVM"}</div></span>
            <a href={`${EXPLORER[a.chainId] ?? EXPLORER[999]}${a.hash}`} target="_blank" rel="noopener noreferrer" aria-label="View transaction" style={{ color: "var(--aqua-deep)", minWidth: 44, minHeight: 44, display: "flex", alignItems: "center", justifyContent: "center" }}><Icon name="ext" size={16} /></a>
          </div>
        ))}
      </div>

      {lend?.enabled && lend.events.length > 0 && (
        <div className="card" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <div className="label">Lending activity on-chain</div>
          {lend.events.slice(0, 40).map((e) => (
            <div key={e.hash + e.kind + e.symbol} className="num" style={{ display: "flex", justifyContent: "space-between", gap: 8, fontSize: 13, paddingTop: 8, borderTop: "1px solid var(--line)" }}>
              <span style={{ fontFamily: "var(--font-sans)" }}>{e.kind} · {e.lender}<div style={{ fontSize: 11, color: "var(--muted)" }}>{when(e.time)}</div></span>
              <span>{e.amount.toLocaleString(undefined, { maximumFractionDigits: 4 })} {e.symbol}</span>
            </div>
          ))}
        </div>
      )}

      {hl && hl.recent.length > 0 && (
        <div className="card" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <div className="label">Latest Hyperliquid fills</div>
          {hl.recent.map((f, i) => (
            <div key={i} className="num" style={{ display: "flex", justifyContent: "space-between", gap: 8, fontSize: 13, paddingTop: 8, borderTop: "1px solid var(--line)" }}>
              <span style={{ fontFamily: "var(--font-sans)" }}>{f.dir} {f.coin}<div style={{ fontSize: 11, color: "var(--muted)" }}>{when(f.time)}</div></span>
              <span style={{ textAlign: "right" }}>{f.sz} @ {usd(f.px)}{f.pnl !== 0 && <div style={{ fontSize: 11, color: tone(f.pnl) }}>{signed(f.pnl)}</div>}</span>
            </div>
          ))}
        </div>
      )}
      <p style={{ margin: 0, fontSize: 12, color: "var(--muted)", lineHeight: 1.5 }}>Hyperliquid numbers come from its public API (latest 2,000 fills and 500 funding payments in the period). {lend?.enabled ? "Lending interest compares what you hold or owe now with what you supplied and borrowed." : "Full lending history needs an HyperEVM explorer API key; until then, the list above shows what you signed through Amphora."}</p>
    </div>
  );
}
