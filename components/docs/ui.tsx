import Link from "next/link";
import { CopyCode } from "@/components/CopyCode";
import { Icon } from "@/components/Icon";

/** Building blocks for docs pages (Mintlify-style: calm type, callouts, steps, cards, code). */
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");

export function H2({ children, id }: { children: string; id?: string }) {
  const i = id ?? slug(children);
  return <h2 id={i} data-toc={children} className="docs-h2" style={{ scrollMarginTop: 90, margin: "40px 0 10px", fontSize: 22, lineHeight: 1.25, fontWeight: 650, letterSpacing: "-0.01em" }}><a href={`#${i}`} style={{ color: "inherit", textDecoration: "none" }}>{children}</a></h2>;
}
export function H3({ children }: { children: string }) {
  return <h3 id={slug(children)} style={{ scrollMarginTop: 90, margin: "26px 0 8px", fontSize: 18, fontWeight: 650 }}>{children}</h3>;
}
export const P = ({ children }: { children: React.ReactNode }) => <p style={{ margin: "0 0 14px", fontSize: 15.5, lineHeight: 1.75, color: "var(--ink-2)" }}>{children}</p>;
export const UL = ({ children }: { children: React.ReactNode }) => <ul style={{ margin: "0 0 16px", paddingLeft: 20, fontSize: 15.5, lineHeight: 1.8, color: "var(--ink-2)" }}>{children}</ul>;
export const A = ({ href, children }: { href: string; children: React.ReactNode }) => href.startsWith("/") ? <Link href={href} style={{ color: "var(--aqua-deep)", fontWeight: 550 }}>{children}</Link> : <a href={href} target="_blank" rel="noopener noreferrer" style={{ color: "var(--aqua-deep)", fontWeight: 550 }}>{children}</a>;
export const C = ({ children }: { children: React.ReactNode }) => <code className="num" style={{ fontSize: "0.88em", padding: "1px 6px", borderRadius: 6, background: "var(--surface-2)", border: "1px solid var(--line)" }}>{children}</code>;

export function Code({ children, title }: { children: string; title?: string }) {
  return (
    <div style={{ margin: "0 0 18px", borderRadius: 12, overflow: "hidden", border: "1px solid var(--line)", background: "var(--code-bg)" }}>
      {title && <div className="num" style={{ padding: "8px 14px", fontSize: 12, color: "#9FB3C8", borderBottom: "1px solid rgba(255,255,255,0.08)" }}>{title}</div>}
      <CopyCode className="num" text={children} style={{ margin: 0, padding: "14px 16px", color: "#DDF5EF", fontSize: 13, lineHeight: 1.6, overflowX: "auto" }} />
    </div>
  );
}

const TONE = {
  note: ["var(--surface-2)", "var(--aqua-deep)", "Note", "info"],
  tip: ["var(--ok-bg)", "var(--ok-fg)", "Tip", "check"],
  warn: ["var(--warn-bg, #FFF6E5)", "var(--warn-fg)", "Careful", "warn"]
} as const;
/** A hint block: icon, label and text, tinted by tone. */
export function Callout({ tone = "note", children }: { tone?: keyof typeof TONE; children: React.ReactNode }) {
  const [bg, fg, label, icon] = TONE[tone];
  return (
    <div style={{ margin: "0 0 16px", padding: "12px 14px", borderRadius: 12, background: bg, border: "1px solid var(--line)", display: "flex", gap: 10, fontSize: 14.5, lineHeight: 1.65, color: "var(--ink-2)" }}>
      <span style={{ color: fg, flex: "none", marginTop: 2 }}><Icon name={icon} size={17} /></span>
      <div><b style={{ color: fg, marginRight: 6 }}>{label}</b>{children}</div>
    </div>
  );
}

export function Steps({ items }: { items: [string, React.ReactNode][] }) {
  return (
    <ol style={{ listStyle: "none", margin: "0 0 18px", padding: 0, display: "flex", flexDirection: "column", gap: 0 }}>
      {items.map(([t, b], i) => (
        <li key={t} style={{ display: "flex", gap: 14, paddingBottom: 14, position: "relative" }}>
          <span className="num" style={{ flex: "none", width: 26, height: 26, borderRadius: 99, background: "var(--navy)", color: "var(--on-navy)", display: "grid", placeItems: "center", fontSize: 12, fontWeight: 700, zIndex: 1 }}>{i + 1}</span>
          {i < items.length - 1 && <span aria-hidden style={{ position: "absolute", left: 12.5, top: 28, bottom: 0, width: 1, background: "var(--line)" }} />}
          <div style={{ paddingTop: 2 }}><div style={{ fontWeight: 650, fontSize: 15 }}>{t}</div><div style={{ fontSize: 14.5, lineHeight: 1.65, color: "var(--ink-2)" }}>{b}</div></div>
        </li>
      ))}
    </ol>
  );
}

export function Cards({ items }: { items: [string, string, string][] }) {
  return (
    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(min(100%, 220px), 1fr))", gap: 10, margin: "0 0 18px" }}>
      {items.map(([t, d, href]) => (
        <Link key={href} href={href} className="docs-card" style={{ display: "block", padding: "14px 16px", borderRadius: 12, border: "1px solid var(--line)", background: "var(--surface)", textDecoration: "none", color: "var(--ink)" }}>
          <div style={{ fontWeight: 650, fontSize: 15 }}>{t}</div><div style={{ fontSize: 13.5, lineHeight: 1.55, color: "var(--muted)", marginTop: 4 }}>{d}</div>
        </Link>
      ))}
    </div>
  );
}

export function Table({ head, rows }: { head: string[]; rows: React.ReactNode[][] }) {
  return (
    <div style={{ overflowX: "auto", margin: "0 0 18px", border: "1px solid var(--line)", borderRadius: 12 }}>
      <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 14 }}>
        <thead><tr style={{ background: "var(--surface-2)" }}>{head.map((h) => <th key={h} style={{ textAlign: "left", padding: "9px 12px", fontWeight: 650 }}>{h}</th>)}</tr></thead>
        <tbody>{rows.map((r, i) => <tr key={i} style={{ borderTop: "1px solid var(--line)" }}>{r.map((c, j) => <td key={j} style={{ padding: "9px 12px", color: "var(--ink-2)", verticalAlign: "top" }}>{c}</td>)}</tr>)}</tbody>
      </table>
    </div>
  );
}
