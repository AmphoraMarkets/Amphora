import type { Metadata } from "next";
import Link from "next/link";
import { Mark, Wordmark } from "@/components/Mark";
import { Logo } from "@/components/Logo";
import { paramFeed } from "@/lib/paramWatch";

export const revalidate = 300;
export const metadata: Metadata = {
  title: "Risk parameter changes",
  description: "Every change HyperLend, HypurrFi and Morpho vault curators make to LTVs, liquidation thresholds, caps, freezes and vault markets on HyperEVM, as it happens.",
  alternates: { canonical: "/changes" }
};

const day = (t: number) => new Date(t).toISOString().slice(0, 10);
const time = (t: number) => new Date(t).toISOString().slice(11, 16) + " UTC";

export default async function Changes() {
  const { events, watching, since } = await paramFeed();
  const days = [...new Set(events.map((e) => day(e.at)))];
  return (
    <main style={{ maxWidth: 860, margin: "0 auto", padding: "28px 20px 80px", display: "flex", flexDirection: "column", gap: 16 }}>
      <Link href="/" style={{ display: "flex", alignItems: "center", gap: 8, textDecoration: "none" }}><Mark size={26} id="ch" /><Wordmark size={22} /></Link>
      <div>
        <div className="label">Risk parameter changes · HyperEVM</div>
        <h1 className="serif" style={{ margin: "4px 0 0", fontSize: "clamp(38px, 6vw, 60px)", lineHeight: 1.04 }}>When the rules change.</h1>
        <p style={{ margin: "10px 0 0", fontSize: 15, lineHeight: 1.6, color: "var(--ink-2)" }}>
          Lenders and vault curators adjust LTVs, liquidation thresholds, caps and markets. A cut can lower the health of a loan that did nothing.
          Amphora checks {watching || "every"} reserves and vaults every 30 minutes{since ? ` (since ${day(since)})` : ""}, lists each change here,
          and pushes the ones that touch your positions if you have liquidation or withdrawal-risk alerts on.
        </p>
      </div>
      {events.length === 0 && <div className="card" style={{ fontSize: 14, color: "var(--ink-2)" }}>No changes recorded yet. Changes appear here within 30 minutes of happening on-chain.</div>}
      {days.map((d) => (
        <div key={d} className="card" style={{ padding: "14px 18px", display: "flex", flexDirection: "column", gap: 8 }}>
          <div className="label">{d}</div>
          {events.filter((e) => day(e.at) === d).map((e, i) => (
            <div key={i} style={{ display: "grid", gridTemplateColumns: "auto 1fr auto", gap: 10, alignItems: "center", padding: "6px 0", borderTop: i ? "1px solid var(--line)" : "none" }}>
              <Logo name={e.vault ? "Morpho" : e.protocol} size={26} />
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: 14, fontWeight: 600 }}>{e.vault ? <Link href={`/vaults/${e.vault}`}>{e.subject}</Link> : `${e.protocol} · ${e.subject}`}</div>
                <div className="num" style={{ fontSize: 13, color: "var(--ink-2)", overflowWrap: "anywhere" }}>{e.field}: {e.from || "none"} → <b>{e.to || "none"}</b> <span style={{ color: "var(--muted)" }}>· {time(e.at)}</span></div>
              </div>
              <span className={`pill ${e.kind === "risk" ? "pill-thin" : "pill-mod"}`}>{e.kind === "risk" ? "Riskier" : "Change"}</span>
            </div>
          ))}
        </div>
      ))}
      <p style={{ margin: 0, fontSize: 13, color: "var(--muted)" }}>Machine-readable: <a href="/api/v1/changes">/api/v1/changes</a> · <Link href="/vaults">Vault X-ray</Link> · <Link href="/app">Open the app</Link></p>
    </main>
  );
}
