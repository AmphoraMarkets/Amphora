import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CopyCode } from "@/components/CopyCode";
import { tokenInfo, tokenLive, STAKING, TOKEN_TRADE_URL } from "@/lib/token";
import { trackRecord } from "@/lib/trackRecord";
import { pointsTotals } from "@/lib/points";
import { within } from "@/lib/within";
import PointsLookup from "./PointsLookup";

export const revalidate = 300;
export const maxDuration = 60;

export async function generateMetadata(): Promise<Metadata> {
  // Until launch the page does not exist: no title, no index.
  if (!tokenLive()) return { robots: { index: false, follow: false } };
  return { title: "Token", description: "What the Amphora token does: backstop for Amphora's vault and markets, a share of protocol revenue, lower fees and a say in where incentives go.", alternates: { canonical: "/token" } };
}

const usd = (n: number) => (n >= 1e6 ? `$${(n / 1e6).toFixed(2)}M` : n >= 1e3 ? `$${(n / 1e3).toFixed(1)}K` : `$${n.toFixed(2)}`);

export default async function TokenPage() {
  if (!tokenLive()) notFound();
  const [t, r, pts] = await Promise.all([tokenInfo(), within(trackRecord(), 40_000, null), pointsTotals().catch(() => null)]);
  if (!t) notFound();
  const sym = t.symbol ? `$${t.symbol}` : "the token";
  const card: React.CSSProperties = { padding: "18px 20px", display: "flex", flexDirection: "column", gap: 12 };
  const uses: [string, string, string][] = [
    ["Backstop Amphora's lending", `Stake ${sym} as the first cover for bad debt in the Amphora vault and Amphora's own Morpho markets. If either takes a loss, the Safe can use up to 30% of the stake to cover it, the same share for every staker. In return, stakers receive protocol revenue.`, STAKING ? "Live" : "At launch"],
    ["Revenue to stakers", "A fixed share of what Amphora earns (the vault's 10% performance fee, Amphora's liquidations and automation fees) goes to stakers, as USDC or as tokens bought on the market. Every transfer is on-chain and shown on Track record.", STAKING ? "Live" : "At launch"],
    ["Lower fees, more access", "Stakers pay less on automations (auto-protect, auto-refinance), get first place in the keeper queue when markets move fast, and higher limits on the API and the MCP server.", "Next"],
    ["Direct the incentives", "Stakers choose which Amphora markets receive incentives, inside the vault's written risk rules and timelocks.", "Later"],
    ["Run a keeper", "Stake to run keeper and liquidation jobs for Amphora and earn their fees. The stake answers for mistakes or misbehaviour.", "Later"]
  ];
  return (
    <main style={{ maxWidth: 900, margin: "0 auto", padding: "28px 20px 80px", display: "flex", flexDirection: "column", gap: 18 }}>
      <div>
        <div className="label">{t.name}{t.symbol ? ` · $${t.symbol}` : ""} · launched on Montra</div>
        <h1 className="serif" style={{ margin: "4px 0 0", fontSize: "clamp(36px, 6vw, 56px)", lineHeight: 1.04 }}>A token that carries Amphora&apos;s risk and its revenue.</h1>
        <p style={{ margin: "10px 0 0", fontSize: 15, lineHeight: 1.6, color: "var(--ink-2)" }}>{t.symbol ? sym : "The token"} backs Amphora&apos;s own lending and shares in what Amphora earns. Every number below is read live from the chain.</p>
      </div>

      <section className="card" style={card} aria-labelledby="ca">
        <h2 id="ca" style={{ margin: 0, fontSize: 18 }}>Contract (Elysium)</h2>
        <CopyCode text={t.address} dark={false} />
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center", fontSize: 14 }}>
          {t.supply != null && <span>Supply <b className="num">{Math.round(t.supply).toLocaleString("en-US")}</b></span>}
          <a href={`https://elysium.kinetiq.xyz/explorer/address/${t.address}`} target="_blank" rel="noopener">Explorer</a>
          {TOKEN_TRADE_URL && <a href={TOKEN_TRADE_URL} target="_blank" rel="noopener" className="btn btn-aqua" style={{ minHeight: 40 }}>Trade on Montra</a>}
        </div>
      </section>

      <section aria-labelledby="use" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <h2 id="use" style={{ margin: 0, fontSize: 22 }}>What it does</h2>
        {uses.map(([k, v, s]) => (
          <div key={k} className="card" style={{ ...card, gap: 6 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}><h3 style={{ margin: 0, fontSize: 17 }}>{k}</h3><span className={`pill ${s === "Live" ? "pill-deep" : s === "At launch" || s === "Next" ? "pill-mod" : "pill-none"}`}>{s}</span></div>
            <p style={{ margin: 0, fontSize: 14, lineHeight: 1.6, color: "var(--ink-2)" }}>{v}</p>
          </div>
        ))}
      </section>

      {r && (
        <section className="card" style={card} aria-labelledby="rev">
          <h2 id="rev" style={{ margin: 0, fontSize: 18 }}>Where revenue comes from, live</h2>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))", gap: 14 }}>
            <div><div style={{ fontSize: 13, color: "var(--muted)" }}>Amphora vault deposits</div><div className="num" style={{ fontSize: 22, fontWeight: 650 }}>{usd(r.vault?.tvlUsd ?? 0)}</div><div style={{ fontSize: 12, color: "var(--muted)" }}>10% of the interest they earn</div></div>
            <div><div style={{ fontSize: 13, color: "var(--muted)" }}>Liquidations by Amphora</div><div className="num" style={{ fontSize: 22, fontWeight: 650 }}>{r.liquidations.count}</div><div style={{ fontSize: 12, color: "var(--muted)" }}>{r.liquidations.earnedUsd < 0.01 ? "under $0.01 earned" : `${usd(r.liquidations.earnedUsd)} earned`}</div></div>
            <div><div style={{ fontSize: 13, color: "var(--muted)" }}>Keeper transactions, 30 days</div><div className="num" style={{ fontSize: 22, fontWeight: 650 }}>{r.keepers.acted30}</div></div>
          </div>
          <p style={{ margin: 0, fontSize: 13, color: "var(--muted)" }}>Amphora is new, so these numbers are small. Nothing here promises a return. Full history on <Link href="/track-record">Track record</Link>.</p>
        </section>
      )}

      <section className="card" style={card} aria-labelledby="pts">
        <h2 id="pts" style={{ margin: 0, fontSize: 18 }}>Amphora Points</h2>
        <p style={{ margin: 0, fontSize: 14, lineHeight: 1.6, color: "var(--ink-2)" }}>Counted once a day from the chain since the vault opened: 1 point per $1 in the Amphora vault, 1 per $1 supplied and 2 per $1 borrowed in Amphora&apos;s markets, and 0.5 per $1 of debt under auto-protect. Team wallets are left out.{pts ? ` ${pts.wallets.toLocaleString("en-US")} wallets so far.` : ""}</p>
        <PointsLookup />
      </section>

      <p style={{ margin: 0, fontSize: 12, color: "var(--muted)" }}>Not investment advice. Tokens can lose all their value; staked tokens can be slashed to cover bad debt.</p>
    </main>
  );
}
