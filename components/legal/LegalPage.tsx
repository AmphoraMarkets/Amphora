/** Shared layout for the Terms and Privacy pages. */
export function LegalPage({ label, title, updated, intro, sections }: { label: string; title: string; updated: string; intro: string; sections: [string, React.ReactNode][] }) {
  return (
    <main style={{ maxWidth: 760, margin: "0 auto", padding: "40px 20px 100px" }}>
      <div className="label">{label} · updated {updated}</div>
      <h1 className="serif" style={{ margin: "6px 0 16px", fontSize: "clamp(44px, 7vw, 72px)", lineHeight: 0.98 }}>{title}</h1>
      <p style={{ margin: "0 0 8px", fontSize: 17, lineHeight: 1.65, color: "var(--ink-2)" }}>{intro}</p>
      <nav aria-label="On this page" style={{ display: "flex", flexWrap: "wrap", gap: 8, margin: "22px 0 8px" }}>
        {sections.map(([h], i) => <a key={h} href={`#s${i + 1}`} className="pill pill-mod" style={{ textDecoration: "none" }}>{h}</a>)}
      </nav>
      {sections.map(([h, body], i) => (
        <section key={h} id={`s${i + 1}`} style={{ scrollMarginTop: 80 }}>
          <h2 className="serif" style={{ margin: "40px 0 12px", fontSize: "clamp(26px, 3.4vw, 34px)", lineHeight: 1.1, display: "flex", gap: 12, alignItems: "baseline" }}>
            <span className="num" style={{ fontSize: 14, color: "#1FB5A6" }}>{String(i + 1).padStart(2, "0")}</span>{h}
          </h2>
          <div className="legal-body" style={{ fontSize: 16, lineHeight: 1.7, color: "var(--ink-2)" }}>{body}</div>
        </section>
      ))}
    </main>
  );
}
