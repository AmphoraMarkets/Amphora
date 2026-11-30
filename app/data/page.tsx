import type { Metadata } from "next";
import Link from "next/link";
import { Mark, Wordmark } from "@/components/Mark";
import { DATASETS } from "@/lib/datasets";
import { SITE } from "@/lib/site";

export const metadata: Metadata = {
  title: "Data hub",
  description: "Download Amphora's HyperEVM lending history as CSV or JSON: rates, safety grades, bad debt, liquidations, parameter changes, oracle incidents and weekly reports.",
  alternates: { canonical: "/data" }
};

export default function Data() {
  return (
    <main style={{ maxWidth: 860, margin: "0 auto", padding: "28px 20px 80px", display: "flex", flexDirection: "column", gap: 12 }}>
      <Link href="/" style={{ display: "flex", alignItems: "center", gap: 8, textDecoration: "none" }}><Mark size={26} id="dh" /><Wordmark size={22} /></Link>
      <div>
        <div className="label">Developers · Data hub</div>
        <h1 className="serif" style={{ margin: "4px 0 0", fontSize: "clamp(38px, 6vw, 60px)", lineHeight: 1.04 }}>Take the data with you.</h1>
        <p style={{ margin: "10px 0 0", fontSize: 15, lineHeight: 1.6, color: "var(--ink-2)" }}>Everything Amphora records about lending on HyperEVM, as plain tables for spreadsheets, notebooks and research. Free, updated continuously, licensed CC BY 4.0.</p>
      </div>
      {DATASETS.map((d) => (
        <div key={d.id} className="card" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <div style={{ display: "flex", justifyContent: "space-between", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
            <b style={{ fontSize: 16 }}>{d.title}</b>
            <span style={{ display: "flex", gap: 8 }}><a className="btn btn-dark" style={{ minHeight: 38, padding: "0 14px", fontSize: 13 }} href={`/api/data/${d.id}`}>CSV</a><a className="btn btn-ghost" style={{ minHeight: 38, padding: "0 14px", fontSize: 13 }} href={`/api/data/${d.id}?format=json`}>JSON</a></span>
          </div>
          <div style={{ fontSize: 14, color: "var(--ink-2)", lineHeight: 1.5 }}>{d.description}</div>
          <code style={{ fontSize: 12, color: "var(--muted)", overflowWrap: "anywhere" }}>{d.columns.join(", ")}</code>
        </div>
      ))}
      <div className="card" style={{ fontSize: 14, lineHeight: 1.6 }}>
        <b>Cite as:</b> Amphora, &quot;HyperEVM lending data&quot;, {SITE}/data, retrieved on the date you downloaded it. License: <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener">CC BY 4.0</a>. Data goes back as far as Amphora has been recording each set and is provided as is.
      </div>
      <p style={{ margin: 0, fontSize: 13, color: "var(--muted)" }}><Link href="/docs">Live API</Link> · <Link href="/mcp">MCP server</Link> · <Link href="/webhooks">Webhooks</Link></p>
    </main>
  );
}
