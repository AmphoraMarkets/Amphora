import type { Metadata } from "next";
import Link from "next/link";
import { Logo } from "@/components/Logo";
import { EXPLORER } from "@/lib/chains";
import { trackRecord, VAULT_LAUNCH } from "@/lib/trackRecord";
import { within } from "@/lib/within";

export const revalidate = 300;
export const fetchCache = "force-cache";
export const dynamic = "force-static";
export const maxDuration = 60;

export const metadata: Metadata = {
  title: "Track record",
  description: "Amphora in numbers, from launch: the USDC vault's size and returns, every keeper action, uptime, incidents and whether each contract is still held by the Safe.",
  alternates: { canonical: "/track-record" }
};

const usd = (n: number) => (n >= 1e6 ? `$${(n / 1e6).toFixed(2)}M` : n >= 1e3 ? `$${(n / 1e3).toFixed(1)}K` : `$${n.toFixed(2)}`);
const pct = (n: number | null, d = 2) => (n == null ? "—" : `${n.toFixed(d)}%`);
const ago = (t: number | null) => { if (!t) return "never"; const m = Math.round((Date.now() - t) / 60000); return m < 90 ? `${m} min ago` : m < 2880 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`; };
const when = (t: number) => new Date(t).toISOString().slice(0, 16).replace("T", " ") + " UTC";
const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;

function Stat({ k, v, sub }: { k: string; v: React.ReactNode; sub?: string }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
      <span style={{ fontSize: 13, color: "var(--muted)" }}>{k}</span>
      <span className="num" style={{ fontSize: 26, fontWeight: 650 }}>{v}</span>
      {sub && <span style={{ fontSize: 12, color: "var(--muted)" }}>{sub}</span>}
    </div>
  );
}

/** Share price since launch, drawn as a thin line (only once there are two daily snapshots). */
function Spark({ points }: { points: { day: string; price: number }[] }) {
  if (points.length < 2) return <p style={{ margin: 0, fontSize: 13, color: "var(--muted)" }}>The share-price line appears after the second daily snapshot. One is taken every UTC day from launch.</p>;
  const ys = points.map((p) => p.price), lo = Math.min(...ys), hi = Math.max(...ys), w = 640, h = 120;
  const d = points.map((p, i) => `${i ? "L" : "M"}${((i / (points.length - 1)) * w).toFixed(1)} ${(h - ((p.price - lo) / (hi - lo || 1)) * (h - 10) - 5).toFixed(1)}`).join(" ");
  return (
    <svg viewBox={`0 0 ${w} ${h}`} style={{ width: "100%", height: 120 }} role="img" aria-label={`Share price from ${points[0].day} (${points[0].price.toFixed(6)}) to ${points.at(-1)!.day} (${points.at(-1)!.price.toFixed(6)})`}>
      <path d={d} fill="none" stroke="var(--aqua)" strokeWidth="2.5" strokeLinejoin="round" />
    </svg>
  );
}

export default async function TrackRecord() {
  const r = await within(trackRecord(), 50_000, null);
  const card: React.CSSProperties = { padding: "18px 20px", display: "flex", flexDirection: "column", gap: 14 };
  const grid: React.CSSProperties = { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 16 };
  const row: React.CSSProperties = { display: "flex", justifyContent: "space-between", gap: 12, fontSize: 14, padding: "8px 0", borderTop: "1px solid var(--line)" };
  return (
    <main style={{ maxWidth: 900, margin: "0 auto", padding: "28px 20px 80px", display: "flex", flexDirection: "column", gap: 18 }}>
      <div>
        <div className="label">Since launch on {VAULT_LAUNCH} · updated every 5 minutes</div>
        <h1 className="serif" style={{ margin: "4px 0 0", fontSize: "clamp(36px, 6vw, 56px)", lineHeight: 1.04 }}>Track record</h1>
        <p style={{ margin: "10px 0 0", fontSize: 15, lineHeight: 1.6, color: "var(--ink-2)" }}>What Amphora has actually done, read from the chain and from the keepers&apos; own logs. Small numbers stay small here: nothing is rounded up or estimated.</p>
      </div>

      {!r && <div className="card" style={card}>The numbers could not be read just now. They refresh every few minutes.</div>}

      {r?.vault && (
        <section className="card" style={card} aria-labelledby="v">
          <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
            <Logo name="Amphora" size={30} /><h2 id="v" style={{ margin: 0, fontSize: 20 }}>Amphora USDC vault</h2>
            <a href={`${EXPLORER}/address/${r.vault.address}`} target="_blank" rel="noopener" className="num" style={{ fontSize: 13, marginLeft: "auto" }}>{short(r.vault.address)}</a>
          </div>
          <div style={grid}>
            <Stat k="Deposits" v={usd(r.vault.tvlUsd)} sub={`launch limit ${usd(r.vault.launchCapUsd)}`} />
            <Stat k="Share price" v={r.vault.sharePrice.toFixed(6)} sub="USDC per share, started at 1.000000" />
            <Stat k="APY now" v={pct(r.vault.apyNow)} sub="after the 10% fee" />
            <Stat k="APY since launch" v={pct(r.vault.sinceLaunchApy)} sub={r.vault.sinceLaunchApy == null ? "shown after 7 days of history" : `over ${r.vault.history.length} daily snapshots`} />
          </div>
          <Spark points={r.vault.history} />
          <div>
            <div className="label" style={{ marginBottom: 4 }}>Where the money is</div>
            {r.vault.markets.map((m) => (
              <div key={m.id} style={row}><Link href={`/morpho/${m.id}`}>{m.name}</Link><span className="num" style={{ color: "var(--muted)" }}>{usd(m.usd)} of {usd(m.capUsd)} cap · {pct(m.supplyApy)}</span></div>
            ))}
            {r.vault.pending.map((p) => (
              <div key={p.id} style={row}><Link href={`/morpho/${p.id}`}>Amphora market · USOL</Link><span className="num" style={{ color: "var(--muted)" }}>cap {usd(p.capUsd)} applies {when(p.validAt)}</span></div>
            ))}
          </div>
          <p style={{ margin: 0, fontSize: 13, color: "var(--muted)" }}>Owner {short(r.vault.owner)} (the Amphora Safe). New or larger caps wait {Math.round(r.vault.timelockH)} hours on-chain before they apply. <Link href="/vault">The rules</Link></p>
        </section>
      )}

      {r && (
        <section className="card" style={card} aria-labelledby="k">
          <h2 id="k" style={{ margin: 0, fontSize: 20 }}>Keepers, last 30 days</h2>
          <div style={grid}>
            <Stat k="Transactions sent" v={r.keepers.acted30} />
            <Stat k="Protective actions" v={r.keepers.protective30} sub="auto-protect, guards, soft liquidations, stops" />
            <Stat k="Failed" v={r.keepers.failed30} sub="retried on the next run" />
            <Stat k="Liquidations by Amphora" v={r.liquidations.count} sub={r.liquidations.count ? (r.liquidations.earnedUsd < 0.01 ? "under $0.01 earned" : `${usd(r.liquidations.earnedUsd)} earned`) : undefined} />
          </div>
          <div>
            {r.keepers.jobs.map((j) => (
              <div key={j.id} style={row}><span>{j.name}</span><span className="num" style={{ color: "var(--muted)" }}>{j.acted30} sent · {j.failed30} failed · last run {ago(j.lastRun)}</span></div>
            ))}
          </div>
        </section>
      )}

      {r && (
        <section className="card" style={card} aria-labelledby="u">
          <h2 id="u" style={{ margin: 0, fontSize: 20 }}>Reliability, last 30 days</h2>
          <div style={grid}>
            {r.reliability.groups.map((g) => <Stat key={g.group} k={g.group} v={g.pct == null ? "—" : `${(g.pct * 100).toFixed(g.pct > 0.999 ? 2 : 1)}%`} sub="checks fully up" />)}
          </div>
          <p style={{ margin: 0, fontSize: 14, color: "var(--ink-2)" }}>{r.reliability.incidents30} incident{r.reliability.incidents30 === 1 ? "" : "s"} recorded{r.reliability.open ? `, ${r.reliability.open} open now` : ", none open now"}. Every one is listed with its start and end on <Link href="/status">Status</Link>.</p>
          <p style={{ margin: 0, fontSize: 13, color: "var(--muted)" }}>Until 2 Dec 2026, 13:00 UTC the chain check read HyperEVM only through the public node, which rate-limits often, so most chain incidents before then were that node refusing the check rather than Amphora being down. Since then it uses the same private-first node list as the app and keepers. The record is left as it was.</p>
        </section>
      )}

      {r && (
        <section className="card" style={card} aria-labelledby="c">
          <h2 id="c" style={{ margin: 0, fontSize: 20 }}>Contracts</h2>
          <p style={{ margin: 0, fontSize: 15 }}><b className="num">{r.contracts.ok} of {r.contracts.total}</b> contracts have the expected owner and keeper right now, checked every five minutes.</p>
          {r.contracts.issues.map((i) => <div key={i.name} style={row}><span>{i.name}</span><span style={{ color: "var(--warn-fg)" }}>{i.detail}</span></div>)}
          <p style={{ margin: 0, fontSize: 13, color: "var(--muted)" }}>Addresses and source on <Link href="/docs/contracts">Contracts</Link>. No external audit yet; self-review notes are in the repository.</p>
        </section>
      )}

      {r && <p style={{ margin: 0, fontSize: 12, color: "var(--muted)" }}>Read {when(r.at)}. Not advice; past results do not predict future ones.</p>}
    </main>
  );
}
