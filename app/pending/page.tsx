import type { Metadata } from "next";
import Link from "next/link";
import { Mark, Wordmark } from "@/components/Mark";
import { Logo } from "@/components/Logo";
import StatusSubscribe from "@/components/app/StatusSubscribe";
import { pendingChanges, type Pending } from "@/lib/pending";

export const dynamic = "force-dynamic";
export const maxDuration = 60;
export const metadata: Metadata = {
  title: "Pending vault changes",
  description: "What Morpho vault curators on HyperEVM have queued behind their timelock (new markets, cap raises, removals, timelock and guardian changes) and when each can take effect.",
  alternates: { canonical: "/pending" }
};

const LABEL: Record<Pending["kind"], string> = { "new-market": "New market", cap: "Cap change", removal: "Removal", timelock: "Timelock", guardian: "Guardian" };
const TONE: Record<string, [string, string]> = { A: ["var(--ok-bg)", "var(--ok-fg)"], B: ["#e4eefc", "#1d4fa8"], C: ["var(--warn-bg)", "var(--warn-fg)"], D: ["var(--err-bg)", "var(--err-fg)"] };
function until(t: number) {
  const s = t - Math.floor(Date.now() / 1000);
  if (s <= 0) return "ready: can apply any time";
  const d = Math.floor(s / 86_400), h = Math.floor((s % 86_400) / 3600), m = Math.floor((s % 3600) / 60);
  return `in ${d ? `${d}d ` : ""}${h}h${d ? "" : ` ${m}m`}`;
}

export default async function PendingPage() {
  const now = Math.floor(Date.now() / 1000);
  // Upcoming first (soonest on top), then changes whose wait is over but nobody accepted yet.
  const ps = (await pendingChanges().catch(() => [] as Pending[])).sort((a, b) => Number(a.validAt <= now) - Number(b.validAt <= now) || (a.validAt <= now ? b.validAt - a.validAt : a.validAt - b.validAt));
  return (
    <main style={{ maxWidth: 900, margin: "0 auto", padding: "28px 20px 80px", display: "flex", flexDirection: "column", gap: 12 }}>
      <Link href="/" style={{ display: "flex", alignItems: "center", gap: 8, textDecoration: "none" }}><Mark size={26} id="pd" /><Wordmark size={22} /></Link>
      <div>
        <div className="label">Pending vault changes · Morpho · HyperEVM</div>
        <h1 className="serif" style={{ margin: "4px 0 0", fontSize: "clamp(38px, 6vw, 60px)", lineHeight: 1.04 }}>See it before it lands.</h1>
        <p style={{ margin: "10px 0 0", fontSize: 15, lineHeight: 1.6, color: "var(--ink-2)" }}>Morpho vaults make curators wait out a timelock before adding a market, raising a cap or loosening control. That wait exists so depositors can react. Here is everything queued right now, read on-chain, with when it can apply.</p>
      </div>
      <StatusSubscribe kind="system" />
      {ps.length === 0 && <div className="card" style={{ fontSize: 14, color: "var(--ink-2)" }}>Nothing is queued in any vault right now.</div>}
      {ps.map((p) => (
        <div key={p.key} className="card" style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
          <Logo name={/felix/i.test(p.vaultName) ? "Felix" : "Morpho"} size={30} />
          <div style={{ flex: 1, minWidth: 220 }}>
            <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
              <span className={`pill ${p.kind === "new-market" || p.kind === "timelock" || p.kind === "guardian" ? "pill-thin" : "pill-mod"}`}>{LABEL[p.kind]}</span>
              <Link href={`/vaults/${p.vault}`} style={{ fontWeight: 600 }}>{p.vaultName}</Link>
              <span style={{ fontSize: 12, color: "var(--muted)" }}>${(p.tvlUsd / 1e6).toFixed(1)}M</span>
            </div>
            <div style={{ fontSize: 14, marginTop: 4 }}>{p.marketId ? <Link href={`/morpho/${p.marketId}`}>{p.what}</Link> : p.what}: <span className="num">{p.from} → <b>{p.to}</b></span>
              {p.marketGrade && <span className="num" style={{ marginLeft: 8, padding: "1px 7px", borderRadius: 6, fontWeight: 700, fontSize: 12, background: TONE[p.marketGrade]?.[0], color: TONE[p.marketGrade]?.[1] }}>{p.marketGrade}</span>}
            </div>
          </div>
          <div className="num" style={{ textAlign: "right", fontSize: 13 }}><b>{until(p.validAt)}</b><div style={{ color: "var(--muted)", fontSize: 12 }}>{new Date(p.validAt * 1000).toISOString().slice(0, 16).replace("T", " ")} UTC</div></div>
        </div>
      ))}
      <p style={{ margin: 0, fontSize: 13, color: "var(--muted)" }}>Covers MetaMorpho V1 vaults; cap cuts apply at once and never show here. Holders of a vault with liquidation or withdrawal alerts on get a push when something new is queued. <Link href="/changes">Applied changes</Link> · <Link href="/curators">Curators</Link></p>
    </main>
  );
}
