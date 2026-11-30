import type { Metadata } from "next";
import Link from "next/link";
import { Mark, Wordmark } from "@/components/Mark";
import { grades, type Grade } from "@/lib/grades";
import { SITE } from "@/lib/site";

export const dynamic = "force-dynamic";
export const maxDuration = 60;
export const metadata: Metadata = {
  title: "Safety grade badges",
  description: "Live Amphora safety-grade badges for HyperEVM lenders, Morpho markets and vaults, to embed in docs, sites and READMEs.",
  alternates: { canonical: "/badges" }
};

const pre: React.CSSProperties = { margin: 0, padding: "8px 10px", borderRadius: 10, background: "var(--surface-3)", fontSize: 12, overflowX: "auto", whiteSpace: "pre" };

export default async function Badges() {
  const gs = (await grades().catch(() => [] as Grade[])).sort((a, b) => (a.kind === b.kind ? b.sizeUsd - a.sizeUsd : a.kind === "lender" ? -1 : b.kind === "lender" ? 1 : a.kind === "vault" ? -1 : 1)).slice(0, 30);
  return (
    <main style={{ maxWidth: 860, margin: "0 auto", padding: "28px 20px 80px", display: "flex", flexDirection: "column", gap: 12 }}>
      <Link href="/" style={{ display: "flex", alignItems: "center", gap: 8, textDecoration: "none" }}><Mark size={26} id="bg" /><Wordmark size={22} /></Link>
      <div>
        <div className="label">Developers · Badges</div>
        <h1 className="serif" style={{ margin: "4px 0 0", fontSize: "clamp(38px, 6vw, 60px)", lineHeight: 1.04 }}>Show your grade.</h1>
        <p style={{ margin: "10px 0 0", fontSize: 15, lineHeight: 1.6, color: "var(--ink-2)" }}>Lenders, curators and integrators can embed a live Amphora safety badge. It updates by itself as the grade changes and links to the checks behind it.</p>
      </div>
      {gs.map((g) => {
        const src = `${SITE}/api/badge/${encodeURIComponent(g.key)}`;
        const link = `${SITE}/grades`;
        return (
          <div key={g.key} className="card" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
              <b style={{ flex: 1, minWidth: 180 }}>{g.name}</b>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={`/api/badge/${encodeURIComponent(g.key)}`} alt={`Amphora safety grade ${g.grade}`} height={20} />
            </div>
            <pre style={pre}>{`[![Amphora safety](${src})](${link})`}</pre>
            <pre style={pre}>{`<a href="${link}"><img src="${src}" alt="Amphora safety grade" height="20"></a>`}</pre>
          </div>
        );
      })}
      <p style={{ margin: 0, fontSize: 13, color: "var(--muted)" }}>Badge URL: <code>/api/badge/&lt;key&gt;</code> where key is a lender id (<code>hyperlend</code>, <code>hypurrfi</code>, <code>felix</code>), <code>morpho:&lt;market id&gt;</code> or <code>vault:&lt;address&gt;</code>. <Link href="/grades">How grades work</Link></p>
    </main>
  );
}
