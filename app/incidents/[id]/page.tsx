import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Mark, Wordmark } from "@/components/Mark";
import { readIncidents, shareText } from "@/lib/incidents";
import { EXPLORER } from "@/lib/chains";
import { SITE } from "@/lib/site";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const id = (await params).id;
  const i = (await readIncidents().catch(() => [])).find((x) => x.id === id);
  return i ? { title: i.title, description: `Incident on HyperEVM lending: ${i.title}. Timeline and market context by Amphora.`, alternates: { canonical: `/incidents/${i.id}` } } : { title: "Incident not found" };
}

const money = (n: number) => (n >= 1e6 ? `$${(n / 1e6).toFixed(2)}M` : `$${Math.round(n / 1e3)}K`);

export default async function IncidentPage({ params }: { params: Promise<{ id: string }> }) {
  const id = (await params).id;
  const i = (await readIncidents().catch(() => [])).find((x) => x.id === id);
  if (!i) notFound();
  const c = i.context;
  const facts: [string, string][] = [
    ...(c.price && i.coin ? [[`${i.coin} at start`, `$${c.price.toLocaleString("en-US", { maximumFractionDigits: 2 })}${c.change24h != null ? ` (${c.change24h >= 0 ? "+" : ""}${(c.change24h * 100).toFixed(1)}% 24h)` : ""}`] as [string, string]] : []),
    ...(c.bidDepth5 ? [["Bids within 5%", money(c.bidDepth5)] as [string, string]] : []),
    ...(c.cascadeOverAt !== undefined && i.coin ? [["Cascade outran the book at", c.cascadeOverAt == null ? "no step to −50%" : `−${Math.round(c.cascadeOverAt * 100)}%`] as [string, string]] : []),
    ...(i.totalUsd ? [[i.kind === "bad-debt" ? "Bad debt" : "Debt repaid", money(i.totalUsd)] as [string, string]] : [])
  ];
  return (
    <main style={{ maxWidth: 820, margin: "0 auto", padding: "28px 20px 80px", display: "flex", flexDirection: "column", gap: 14 }}>
      <Link href="/" style={{ display: "flex", alignItems: "center", gap: 8, textDecoration: "none" }}><Mark size={26} id="ii" /><Wordmark size={22} /></Link>
      <div>
        <div className="label"><Link href="/incidents">Incidents</Link> · {i.status === "open" ? "open" : "closed"} · started {new Date(i.startedAt).toISOString().slice(0, 16).replace("T", " ")} UTC</div>
        <h1 className="serif" style={{ margin: "4px 0 0", fontSize: "clamp(32px, 5vw, 48px)", lineHeight: 1.08 }}>{i.title}</h1>
      </div>
      {facts.length > 0 && <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: 10 }}>{facts.map(([k, v]) => <div key={k} className="card" style={{ padding: "12px 14px" }}><div style={{ fontSize: 12, color: "var(--muted)" }}>{k}</div><div className="num" style={{ fontSize: 17, fontWeight: 600 }}>{v}</div></div>)}</div>}
      <div className="card" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <div className="label">Timeline (UTC)</div>
        {[...i.timeline].sort((a, b) => a.t - b.t).map((e, k) => (
          <div key={k} style={{ display: "grid", gridTemplateColumns: "120px 1fr", gap: 10, fontSize: 14 }}>
            <span className="num" style={{ color: "var(--muted)" }}>{new Date(e.t).toISOString().slice(5, 16).replace("T", " ")}</span>
            <span>{e.text}{e.tx && <> · <a href={`${EXPLORER}/tx/${e.tx}`} target="_blank" rel="noopener">tx</a></>}</span>
          </div>
        ))}
      </div>
      <div className="card" style={{ display: "flex", flexDirection: "column", gap: 6 }}>
        <div className="label">Share</div>
        <pre style={{ margin: 0, whiteSpace: "pre-wrap", fontSize: 13, background: "var(--surface-3)", padding: 12, borderRadius: 10 }}>{shareText(i, SITE)}</pre>
      </div>
      <p style={{ margin: 0, fontSize: 13, color: "var(--muted)" }}>{i.links.map((l, k) => <span key={l.href}>{k ? " · " : ""}<Link href={l.href}>{l.label}</Link></span>)} · Detected automatically from on-chain data; facts, not advice.</p>
    </main>
  );
}
