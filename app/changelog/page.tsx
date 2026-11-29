import type { Metadata } from "next";
import Link from "next/link";
import { Mark, Wordmark } from "@/components/Mark";
import { Icon } from "@/components/Icon";
import { CHANGELOG } from "@/lib/changelog";
import SeenRelease from "@/components/app/SeenRelease";

export const metadata: Metadata = {
  title: "What's new",
  description: "Every Amphora release: new tools, improvements and security work, newest first.",
  alternates: { canonical: "/changelog", types: { "application/rss+xml": "/changelog/rss.xml" } }
};

const TAG = { New: "pill-deep", Improved: "pill-mod", Security: "pill-thin" } as const;

export default function Changelog() {
  return (
    <div style={{ position: "relative", minHeight: "100vh", overflowX: "clip" }}>
      <SeenRelease />
      <header style={{ position: "sticky", top: 12, zIndex: 20, padding: "0 12px" }}>
        <div className="glass" style={{ maxWidth: 820, margin: "0 auto", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, minHeight: 60, padding: "0 8px 0 18px", borderRadius: 999 }}>
          <Link href="/" aria-label="Amphora home" style={{ display: "flex", alignItems: "center", gap: 8, textDecoration: "none" }}><Mark size={26} id="cl" /><Wordmark size={23} /><span className="label hide-sm" style={{ marginLeft: 8 }}>What&apos;s new</span></Link>
          <Link href="/app" className="btn btn-dark" style={{ minHeight: 46, padding: "0 20px" }}>Launch app <Icon name="arrow" size={16} /></Link>
        </div>
      </header>
      <main><article style={{ maxWidth: 720, margin: "0 auto", padding: "40px 20px 100px" }}>
        <div className="label">Changelog · <a href="/changelog/rss.xml">RSS</a></div>
        <h1 className="serif" style={{ margin: "6px 0 28px", fontSize: "clamp(44px, 7vw, 76px)", lineHeight: 0.98 }}>What&apos;s new.</h1>
        <ol style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 14 }}>
          {CHANGELOG.map((r) => (
            <li key={r.id} id={`r${r.id}`} className="card" style={{ padding: "18px 20px", scrollMarginTop: 100 }}>
              <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
                <span className={`pill ${TAG[r.tag]}`}>{r.tag}</span>
                <time className="num" dateTime={r.date} style={{ fontSize: 13, color: "var(--muted)" }}>{r.date}</time>
              </div>
              <h2 style={{ margin: "10px 0 8px", fontSize: 20, lineHeight: 1.3 }}>{r.title}</h2>
              <ul style={{ margin: 0, paddingLeft: 18, display: "flex", flexDirection: "column", gap: 6, fontSize: 15, lineHeight: 1.6, color: "var(--ink-2)" }}>
                {r.items.map((i) => <li key={i}>{i}</li>)}
              </ul>
            </li>
          ))}
        </ol>
      </article></main>
    </div>
  );
}
