"use client";
import { useQuery } from "@tanstack/react-query";
import { PageTitle, Skeleton, TierPill } from "@/components/app/ui";
import ElysiumBridge from "@/components/app/ElysiumBridge";
import WithdrawalTracker from "@/components/app/WithdrawalTracker";
import { Icon } from "@/components/Icon";
import type { ElysiumToken } from "@/lib/elysium";
import { pct, usd } from "@/lib/format";

const price = (n: number) => (n >= 1 ? usd(n) : n >= 0.01 ? `$${n.toFixed(4)}` : `$${n.toPrecision(3)}`);

function TokenIcon({ t }: { t: ElysiumToken }) {
  if (t.image) return <img src={t.image} alt="" width={34} height={34} style={{ borderRadius: "50%", flexShrink: 0, background: "var(--surface-2)" }} loading="lazy" />;
  const hue = [...t.address].reduce((a, c) => a + c.charCodeAt(0), 0) % 360;
  return <span aria-hidden style={{ width: 34, height: 34, borderRadius: "50%", flexShrink: 0, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 12, fontWeight: 700, color: "#fff", background: `linear-gradient(135deg, hsl(${hue} 60% 45%), hsl(${(hue + 50) % 360} 60% 35%))` }}>{t.symbol.slice(0, 2)}</span>;
}

export default function ElysiumPage() {
  const q = useQuery({ queryKey: ["elysium-tokens"], queryFn: async () => (await (await fetch("/api/elysium")).json()) as { tokens: ElysiumToken[] }, refetchInterval: 300_000 });
  const tokens = q.data?.tokens ?? [];
  const usable = tokens.filter((t) => t.safeLtv > 0).length;
  return (
    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 420px), 1fr))", gap: 16, alignItems: "start" }}>
      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        <PageTitle eyebrow="Kinetiq's Hyperliquid L2" title="Elysium" sub="Move HYPE onto Elysium and see which Elysium tokens are deep enough to borrow against." />
        <ElysiumBridge />
        <WithdrawalTracker />
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
          <div className="label">Elysium tokens · collateral grade</div>
          {!q.isLoading && <span style={{ fontSize: 13, color: "var(--muted)", whiteSpace: "nowrap" }}>{usable} of {tokens.length} borrowable</span>}
        </div>
        {q.isLoading && Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} h={64} />)}
        {tokens.map((t, i) => (
          <a key={t.address} href={`https://www.geckoterminal.com/elysium/pools/${t.pool}`} target="_blank" rel="noopener noreferrer" className="card rise lift" style={{ padding: 12, display: "flex", alignItems: "center", gap: 12, textDecoration: "none", color: "inherit", animationDelay: `${Math.min(i, 8) * 0.04}s` }}>
            <TokenIcon t={t} />
            <div style={{ flexGrow: 1, minWidth: 0 }}>
              <div style={{ fontSize: 15, fontWeight: 600, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{t.symbol}</div>
              <div className="num" style={{ fontSize: 12, color: "var(--muted)" }}>{price(t.priceUsd)} · <span style={{ color: t.change24h >= 0 ? "var(--ok-fg)" : "var(--err-fg)" }}>{t.change24h >= 0 ? "+" : ""}{pct(t.change24h, 1)}</span> · liq {usd(t.liquidityUsd, true)}</div>
            </div>
            <div style={{ textAlign: "right", display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 4 }}>
              <TierPill tier={t.tier} />
              <span className="num" style={{ fontSize: 13, fontWeight: 600 }}>{t.safeLtv ? pct(t.safeLtv, 0) : "—"}</span>
            </div>
          </a>
        ))}
        <div className="card" style={{ display: "flex", alignItems: "center", gap: 12, padding: 14 }}>
          <span style={{ width: 38, height: 38, borderRadius: "50%", background: "var(--hero)", color: "#fff", display: "flex", alignItems: "center", justifyContent: "center", fontWeight: 700, fontSize: 13 }} aria-hidden>Hk</span>
          <div style={{ flexGrow: 1 }}><div style={{ fontSize: 15, fontWeight: 600 }}>Borrow against Elysium tokens</div><div style={{ fontSize: 12, color: "var(--muted)" }}>Hock offers fixed-term HYPE loans, 1–14 days, no liquidations.</div></div>
          <a href="https://hock.markets" target="_blank" rel="noopener noreferrer" className="btn btn-ghost" style={{ minHeight: 44, padding: "0 14px", fontSize: 14 }}>Hock <Icon name="ext" size={14} /></a>
        </div>
        <p style={{ margin: 0, fontSize: 12, lineHeight: 1.5, color: "var(--muted)" }}>Elysium tokens trade on AMMs, not order books. Amphora estimates 2% depth as 1% of pooled liquidity and applies the same safe-LTV curve as HyperCore markets. Pool data from GeckoTerminal, refreshed every 5 minutes.</p>
      </div>
    </div>
  );
}
