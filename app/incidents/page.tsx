import type { Metadata } from "next";
import Link from "next/link";
import { Mark, Wordmark } from "@/components/Mark";
import StatusSubscribe from "@/components/app/StatusSubscribe";
import { readIncidents, type Incident } from "@/lib/incidents";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Incidents",
  description: "Large liquidations, oracles far off market and bad debt jumps on HyperEVM lenders, each with a timeline and the market context, opened automatically by Amphora.",
  alternates: { canonical: "/incidents" }
};
const KIND: Record<Incident["kind"], string> = { liquidation: "Liquidation", oracle: "Oracle", "bad-debt": "Bad debt" };

export default async function Incidents() {
  const xs = await readIncidents().catch(() => [] as Incident[]);
  return (
    <main style={{ maxWidth: 860, margin: "0 auto", padding: "28px 20px 80px", display: "flex", flexDirection: "column", gap: 12 }}>
      <Link href="/" style={{ display: "flex", alignItems: "center", gap: 8, textDecoration: "none" }}><Mark size={26} id="in" /><Wordmark size={22} /></Link>
      <div>
        <div className="label">Incidents · HyperEVM lending</div>
        <h1 className="serif" style={{ margin: "4px 0 0", fontSize: "clamp(38px, 6vw, 60px)", lineHeight: 1.04 }}>What happened, as it happened.</h1>
        <p style={{ margin: "10px 0 0", fontSize: 15, lineHeight: 1.6, color: "var(--ink-2)" }}>Amphora opens an incident by itself when a liquidation of $250K or more lands, a lender&apos;s oracle is 5% or more off Hyperliquid, or bad debt jumps by $50K. Each keeps a timeline and the market context at the moment.</p>
      </div>
      <StatusSubscribe kind="system" />
      {xs.length === 0 && <div className="card" style={{ fontSize: 14, color: "var(--ink-2)" }}>No incidents yet. Quiet is good.</div>}
      {xs.map((i) => (
        <Link key={i.id} href={`/incidents/${i.id}`} className="card" style={{ display: "flex", gap: 12, alignItems: "center", textDecoration: "none", color: "inherit" }}>
          <span className={`pill ${i.status === "open" ? "pill-thin" : "pill-mod"}`}>{i.status === "open" ? "Open" : "Closed"}</span>
          <div style={{ flex: 1, minWidth: 0 }}><div style={{ fontWeight: 600 }}>{i.title}</div><div style={{ fontSize: 12, color: "var(--muted)" }}>{KIND[i.kind]} · {new Date(i.startedAt).toISOString().slice(0, 16).replace("T", " ")} UTC · {i.events} event{i.events > 1 ? "s" : ""}</div></div>
        </Link>
      ))}
      <p style={{ margin: 0, fontSize: 13, color: "var(--muted)" }}><Link href="/radar">Liquidation radar</Link> · <Link href="/oracles">Oracles</Link> · <Link href="/bad-debt">Bad debt</Link> · <Link href="/data">Data hub</Link></p>
    </main>
  );
}
