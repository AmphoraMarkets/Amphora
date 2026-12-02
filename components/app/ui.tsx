import type { Tier } from "@/lib/risk";

export function PageTitle({ eyebrow, title, sub }: { eyebrow?: string; title: React.ReactNode; sub?: string }) {
  return (
    <div style={{ marginBottom: 18 }}>
      {eyebrow && <div className="label" style={{ fontSize: 10.5 }}>{eyebrow}</div>}
      <h1 className="serif" style={{ margin: "2px 0 0", fontSize: "clamp(24px, 3vw, 30px)", lineHeight: 1.15, fontWeight: 650 }}>{title}</h1>
      {sub && <p style={{ margin: "6px 0 0", fontSize: 14, lineHeight: 1.5, color: "var(--muted)", maxWidth: 620 }}>{sub}</p>}
    </div>
  );
}

export function TierPill({ tier }: { tier: Tier }) {
  const cls = tier === "Deep" ? "pill-deep" : tier === "Moderate" ? "pill-mod" : tier === "Thin" ? "pill-thin" : "pill-none";
  return <span className={`pill ${cls}`}>{tier}</span>;
}

export function Stat({ label, value, tone }: { label: string; value: React.ReactNode; tone?: "aqua" | "dark" }) {
  return (
    <div style={{ background: tone === "dark" ? "var(--navy)" : "var(--surface-2)", color: tone === "dark" ? "var(--on-navy)" : undefined, borderRadius: 10, padding: "10px 12px" }}>
      <div style={{ fontSize: 12, color: tone === "dark" ? "var(--on-navy)" : "var(--muted)", opacity: tone === "dark" ? 0.7 : 1 }}>{label}</div>
      <div className="num" style={{ fontSize: 18, fontWeight: 600, color: tone === "aqua" ? "var(--aqua-deep)" : undefined }}>{value}</div>
    </div>
  );
}

/** A load that failed: says what is missing, that nothing left the wallet, and offers a retry. */
export function LoadError({ what, onRetry }: { what: string; onRetry: () => void }) {
  return (
    <div className="card" role="alert" style={{ display: "flex", flexDirection: "column", gap: 10, fontSize: 14, lineHeight: 1.5, color: "var(--ink-2)" }}>
      <b style={{ color: "var(--ink)" }}>{what} did not load.</b>
      <span>A data source is slow or down right now. Nothing was sent from your wallet. <a href="/status">Status</a></span>
      <button onClick={onRetry} className="btn btn-dark" style={{ minHeight: 44, alignSelf: "flex-start" }}>Try again</button>
    </div>
  );
}

export function Skeleton({ h = 64, w }: { h?: number; w?: number }) {
  return <div className="shim" style={{ height: h, width: w, borderRadius: w ? 6 : 12, display: w ? "inline-block" : undefined }} />;
}

const BODY = "M52 38 C36 42 26 56 26 74 C26 96 40 112 60 121 C80 112 94 96 94 74 C94 56 84 42 68 38 Z";
/** Small vessel whose liquid level shows how deep a market is (0..1). */
export function MiniVessel({ level, color = "#22B39A", size = 40, id }: { level: number; color?: string; size?: number; id: string }) {
  const y = 126 - Math.max(0, Math.min(1, level)) * 86;
  return (
    <svg viewBox="0 0 120 146" width={size} height={Math.round(size * 1.22)} aria-hidden>
      <defs><clipPath id={id}><path d={BODY} /></clipPath></defs>
      <path d="M51 22 C37 21 32 34 38 47 M69 22 C83 21 88 34 82 47" fill="none" stroke="#14213D" strokeWidth="6" strokeLinecap="round" />
      <path d={BODY} fill="var(--surface-2)" />
      <g clipPath={`url(#${id})`}><rect x="20" y={y} width="80" height="140" fill={color} style={{ transition: "y .6s" }} /></g>
      <path d={BODY} fill="none" stroke="#14213D" strokeWidth="5" />
      <rect x="41" y="8" width="38" height="10" rx="5" fill="#14213D" />
      <path d="M53 16 H67 V39 H53 Z" fill="none" stroke="#14213D" strokeWidth="5" />
    </svg>
  );
}
