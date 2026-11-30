import type { Metadata } from "next";
import Link from "next/link";
import { Mark, Wordmark } from "@/components/Mark";
import { Logo } from "@/components/Logo";
import { curators, type Curator } from "@/lib/curators";

export const dynamic = "force-dynamic";
export const maxDuration = 60;
export const metadata: Metadata = {
  title: "Curator scorecard",
  description: "Morpho vault curators on HyperEVM compared: assets, safety grade of what they lend to, money in weak or high-LLTV markets, yield paid vs shown, withdrawable share and how often they move funds.",
  alternates: { canonical: "/curators" }
};

const usd = (n: number) => (n >= 1e6 ? `$${(n / 1e6).toFixed(1)}M` : `$${(n / 1e3).toFixed(0)}K`);
const pc = (n: number) => `${(n * 100).toFixed(n < 0.1 && n > 0 ? 1 : 0)}%`;
const TONE: Record<string, [string, string]> = { A: ["var(--ok-bg)", "var(--ok-fg)"], B: ["#e4eefc", "#1d4fa8"], C: ["var(--warn-bg)", "var(--warn-fg)"], D: ["var(--err-bg)", "var(--err-fg)"] };
const Badge = ({ g, size = 34 }: { g: string | null; size?: number }) => g ? <span className="num" style={{ width: size, height: size, borderRadius: 10, display: "inline-grid", placeItems: "center", background: TONE[g][0], color: TONE[g][1], fontWeight: 700, fontSize: size * 0.5, flexShrink: 0 }}>{g}</span> : <span style={{ width: size }} />;

export default async function Curators() {
  const cs = await curators().catch(() => [] as Curator[]);
  return (
    <main style={{ maxWidth: 920, margin: "0 auto", padding: "28px 20px 80px", display: "flex", flexDirection: "column", gap: 12 }}>
      <Link href="/" style={{ display: "flex", alignItems: "center", gap: 8, textDecoration: "none" }}><Mark size={26} id="cu" /><Wordmark size={22} /></Link>
      <div>
        <div className="label">Curator scorecard · Morpho · HyperEVM</div>
        <h1 className="serif" style={{ margin: "4px 0 0", fontSize: "clamp(38px, 6vw, 60px)", lineHeight: 1.04 }}>Who is minding your deposit.</h1>
        <p style={{ margin: "10px 0 0", fontSize: 15, lineHeight: 1.6, color: "var(--ink-2)" }}>A vault is only as safe as its curator&apos;s choices. Each team is scored on the grade of the markets its vaults lend to, how much sits in weaker or high-LLTV markets, whether it paid the APY it showed, and how much depositors can take out now.</p>
      </div>
      {cs.length === 0 && <div className="card" style={{ fontSize: 14 }}>Temporarily unavailable.</div>}
      {cs.map((c) => (
        <details key={c.name} className="card" style={{ padding: "12px 14px" }}>
          <summary style={{ display: "flex", alignItems: "center", gap: 12, cursor: "pointer", listStyle: "none" }}>
            <Badge g={c.grade} />
            <Logo name={c.name} size={24} />
            <div style={{ flex: 1, minWidth: 0 }}><div style={{ fontWeight: 600 }}>{c.name}</div><div style={{ fontSize: 12, color: "var(--muted)" }}>{usd(c.aumUsd)} in {c.vaults.length} vault{c.vaults.length > 1 ? "s" : ""} · {c.moves30} reallocations in 30 days</div></div>
            <div className="num" style={{ fontSize: 12, color: "var(--muted)", textAlign: "right" }}>weak {pc(c.weakShare)}<br />withdrawable {pc(c.liquidShare)}</div>
          </summary>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 8, marginTop: 12 }}>
            {[["Lends to (grade score)", String(Math.round(c.score * 100))], ["In C/D markets", pc(c.weakShare)], ["In 91.5%+ LLTV", pc(c.highLltvShare)], ["Paid vs shown, 30d", c.yieldGap == null ? "—" : `${c.yieldGap >= 0 ? "+" : ""}${c.yieldGap.toFixed(2)} pt`], ["Moved, 30d", usd(c.movedUsd30)]].map(([k, v]) => (
              <div key={k} style={{ background: "var(--surface-2)", borderRadius: 12, padding: "8px 10px" }}><div style={{ fontSize: 11, color: "var(--muted)" }}>{k}</div><div className="num" style={{ fontWeight: 600 }}>{v}</div></div>
            ))}
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 6, marginTop: 10 }}>
            {c.vaults.map((v) => (
              <Link key={v.address} href={`/vaults/${v.address}`} style={{ display: "flex", alignItems: "center", gap: 10, fontSize: 13, textDecoration: "none", color: "inherit" }}>
                <Badge g={v.grade} size={22} /><span style={{ flex: 1 }}>{v.name}</span>
                <span className="num" style={{ color: "var(--muted)" }}>{usd(v.tvlUsd)}{v.fee != null ? ` · fee ${pc(v.fee)}` : ""}{v.paid30 != null ? ` · paid ${v.paid30.toFixed(2)}%` : ""}</span>
              </Link>
            ))}
          </div>
        </details>
      ))}
      <p style={{ margin: 0, fontSize: 13, color: "var(--muted)" }}>Vault grades come from the markets they lend to (<Link href="/grades">grades</Link>); paid vs shown from <Link href="/real-yield">real yield</Link>; reallocations from Morpho&apos;s data. Curator names come from Morpho or the vault name. Not advice.</p>
    </main>
  );
}
