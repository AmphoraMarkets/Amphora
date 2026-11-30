import { SITE } from "@/lib/site";
import Link from "next/link";
import { Mark } from "@/components/Mark";
import { Icon } from "@/components/Icon";
import { Logo } from "@/components/Logo";
import Landscape from "@/components/Landscape";
import SmoothScroll from "@/components/SmoothScroll";
import HeroVessel from "@/components/landing/HeroVessel";
import SiteNav from "@/components/landing/SiteNav";
import { loadRisk } from "@/lib/riskdata";
import { kinetiqStats, loadLenderData, quotesFor } from "@/lib/rates";
import { pendleMarkets } from "@/lib/pendle";
import { radar } from "@/lib/radar";
import { pct, usd } from "@/lib/format";

export const revalidate = 60;
// Data loaders fetch with cache: "no-store" (keepers need fresh reads); here the page-level revalidate decides instead,
// so the page is served from the CDN rather than rendered on every visit.
export const fetchCache = "force-cache";
export const dynamic = "force-static";

async function liveFacts() {
  const [risk, lenders, k, pt, rad] = await Promise.allSettled([loadRisk(14), loadLenderData(), kinetiqStats(), pendleMarkets(), radar()]);
  const rows = risk.status === "fulfilled" ? risk.value : [];
  const hype = rows.find((r) => r.coin === "HYPE");
  const quotes = lenders.status === "fulfilled" ? quotesFor(lenders.value, "HYPE", "USDC") : [];
  return {
    hype,
    best: quotes[0],
    quotes: quotes.slice(0, 3),
    measured: rows.length,
    stakeApy: k.status === "fulfilled" ? (k.value as { apy?: number } | null)?.apy ?? null : null,
    fixed: pt.status === "fulfilled" ? pt.value.slice().sort((a, b) => b.fixedApy - a.fixedApy)[0] ?? null : null,
    atRisk: rad.status === "fulfilled" ? rad.value.atRisk.length : null,
    rows: rows.slice(0, 5)
  };
}

const LBL_NUM = (n: string, text: string, dark = false) => (
  <div className="label" style={{ color: dark ? "var(--foam)" : undefined }}>
    <span style={{ color: dark ? "var(--foam)" : "#1FB5A6" }}>{n}</span> <span style={{ opacity: 0.6 }}>//</span> {text}
  </div>
);

const FAQ = [
  ["Does Amphora hold my funds?", "No. Loans and deposits settle directly on the lender you choose. Amphora's contracts only pass funds through inside a single transaction and hold nothing between them."],
  ["What can the keeper do with my loan?", "Only what you switched on, at your trigger and within your price limit, checked by the contract itself. It cannot withdraw your funds, and you can turn every automation off on Your automations."],
  ["How is the safe LTV calculated?", "From live HyperCore order-book depth: the bids within 2% of the price are mapped onto a loan-to-value curve, capped at 70%. Markets with too little depth get no limit."],
  ["Which lenders are covered?", "HyperLend, HypurrFi, Felix and Morpho on HyperEVM, compared live. Earn adds Kinetiq staking, Pendle fixed yield and curated vaults."],
  ["Is there a token?", "Not yet. Amphora ships the full product first."]
];

const JSONLD = {
  "@context": "https://schema.org",
  "@graph": [
    { "@type": "Organization", name: "Amphora", url: SITE, logo: `${SITE}/icon.svg`, sameAs: ["https://github.com/AmphoraMarkets/Amphora", "https://x.com/AmphoraMarkets"] },
    { "@type": "WebSite", name: "Amphora", url: SITE },
    { "@type": "WebApplication", name: "Amphora", url: `${SITE}/app`, applicationCategory: "FinanceApplication", operatingSystem: "Web", offers: { "@type": "Offer", price: "0", priceCurrency: "USD" } },
    { "@type": "FAQPage", mainEntity: FAQ.map(([q, a]) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: a } })) }
  ]
};

const FOOT_LINK: React.CSSProperties = { color: "rgba(255,255,255,0.86)", textDecoration: "none", fontSize: 14.5, padding: "5px 0", minHeight: 30, display: "inline-flex", alignItems: "center" };
/** Footer: the pages people look for, a few per group. Everything else is one tap away in the data hub and docs. */
const FOOTER: [string, [string, string][]][] = [
  ["Product", [["Borrow", "/app/borrow"], ["Earn", "/app/earn"], ["Markets", "/app/markets"], ["Your automations", "/app/automations"], ["Safe App", "/safe"]]],
  ["Risk data", [["Liquidation radar", "/radar"], ["Safety grades", "/grades"], ["Lender X-ray", "/lenders"], ["Vault X-ray", "/vaults"], ["All data →", "/data"]]],
  ["Build", [["Docs", "/docs"], ["API", "/docs/api"], ["SDK", "/docs/sdk"], ["Webhooks", "/webhooks"], ["MCP server", "/mcp"]]],
  ["Trust", [["Security", "/security"], ["Status", "/status"], ["Help center", "/help"], ["What's new", "/changelog"], ["GitHub", "https://github.com/AmphoraMarkets/Amphora"]]]
];


export default async function Landing() {
  const f = await liveFacts();
  const hypeD2 = f.hype?.depth.find((d) => d.band === 0.02)?.bidUsd;
  const ecosystem = ["Elysium", "Hyperliquid", "Kinetiq", "HyperLend", "HypurrFi", "Felix", "Morpho", "Pendle", "Euler", "Derive"];
  const tierPill = (t: string) => (t === "Deep" ? "pill-deep" : t === "Moderate" ? "pill-mod" : t === "Thin" ? "pill-thin" : "pill-none");

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(JSONLD) }} />
    <div style={{ position: "relative", overflowX: "clip" }}>
      <SmoothScroll />
      <div className="blob" style={{ width: 520, height: 520, left: -200, top: -120, background: "#BDF3E7" }} />
      <div className="blob" style={{ width: 480, height: 480, right: -160, top: 260, background: "#DCD7FF" }} />

      {/* Nav */}
      <SiteNav />

      {/* 1. Hero: one promise, two buttons, live proof */}
      <section style={{ position: "relative", zIndex: 1, marginTop: -58, paddingTop: "clamp(92px, 11vw, 140px)", overflow: "hidden" }}>
        <Landscape variant="light" />
        <div aria-hidden style={{ position: "absolute", inset: 0, background: "radial-gradient(ellipse at 50% 28%, rgba(247,250,250,0.95) 0%, rgba(247,250,250,0.6) 36%, rgba(247,250,250,0) 64%)" }} />
        <div className="wrap" style={{ position: "relative", display: "flex", flexDirection: "column", alignItems: "center", textAlign: "center", gap: 20 }}>
          <div className="rise glass" style={{ display: "inline-flex", alignItems: "center", gap: 8, borderRadius: 999, padding: "7px 14px", fontSize: 14, fontWeight: 600, color: "var(--aqua-deep)" }}>
            <span className="dot-live" />Live on Elysium · Hyperliquid L2
          </div>
          <h1 className="serif rise" style={{ margin: 0, fontSize: "clamp(52px, 9vw, 128px)", lineHeight: 0.92, maxWidth: 1000, animationDelay: ".08s" }}>
            Credit that <em className="grad">knows</em> the market.
          </h1>
          <p className="rise" style={{ margin: 0, fontSize: "clamp(17px, 1.5vw, 20px)", lineHeight: 1.55, color: "var(--ink-2)", maxWidth: 560, animationDelay: ".16s" }}>
            The best rate across every lender in the Hyperliquid stack, limits set by real order-book depth, and loans that protect themselves.
          </p>
          <div className="rise" style={{ display: "flex", gap: 10, flexWrap: "wrap", justifyContent: "center", animationDelay: ".24s" }}>
            <Link href="/app" className="btn btn-dark" style={{ minHeight: 54, padding: "0 28px", fontSize: 16.5 }}>Open app <Icon name="arrow" size={17} /></Link>
            <Link href="/app?demo=1" className="btn btn-ghost glass" style={{ minHeight: 54, padding: "0 24px", fontSize: 16.5 }}>Try the demo</Link>
          </div>

          <div style={{ position: "relative", width: "100%", maxWidth: 860, height: "clamp(300px, 40vw, 480px)", marginTop: 4 }}>
            <div aria-hidden style={{ position: "absolute", left: "50%", top: "50%", width: 400, height: 400, transform: "translate(-50%, -50%)", borderRadius: "50%", background: "conic-gradient(from 200deg, rgba(92,225,214,0.55), rgba(201,195,255,0.6), rgba(255,255,255,0.15), rgba(92,225,214,0.55))", filter: "blur(36px)" }} />
            <div style={{ position: "absolute", inset: 0 }}><HeroVessel size={460} fill={0.62} /></div>
            <div className="glass float" style={{ position: "absolute", left: 0, top: "8%", textAlign: "left", borderRadius: 18, padding: "12px 14px", animationDelay: "-1.5s" }}>
              <div style={{ fontSize: 12, color: "var(--muted)" }}>Best route · USDC vs HYPE</div>
              <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 6 }}>
                {f.best ? <><Logo name={f.best.lender.name} size={24} /><span style={{ fontSize: 15, fontWeight: 600 }}>{f.best.lender.name}</span><span className="num" style={{ fontSize: 15, fontWeight: 600, color: "var(--aqua-deep)" }}>{pct(f.best.borrowApy / 100)}</span></> : <span style={{ fontSize: 15, fontWeight: 600 }}>Comparing lenders…</span>}
              </div>
            </div>
            <div className="glass float" style={{ position: "absolute", right: 0, bottom: "10%", textAlign: "left", borderRadius: 18, padding: "12px 14px", width: 170, animationDelay: "-3s" }}>
              <div style={{ fontSize: 12, color: "var(--muted)" }}>HYPE safe LTV · live</div>
              <div className="num" style={{ fontSize: 22, fontWeight: 600, margin: "2px 0 8px" }}>{f.hype ? pct(f.hype.safeLtv, 0) : "—"}</div>
              <div className="bar-track" style={{ height: 6 }}><div style={{ height: 6, width: `${(f.hype?.safeLtv ?? 0) * 100}%`, borderRadius: 3, background: "var(--aqua)" }} /></div>
            </div>
          </div>
        </div>
        <div style={{ position: "relative", borderTop: "1px solid rgba(20,33,61,0.08)", background: "rgba(255,255,255,0.72)", backdropFilter: "blur(10px)" }}>
          <div className="wrap" style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 16, paddingTop: 22, paddingBottom: 22 }}>
            {[
              [f.best ? pct(f.best.borrowApy / 100, 1) : "—", "Cheapest USDC borrow now"],
              [hypeD2 ? usd(hypeD2, true) : "—", "HYPE bids within 2%"],
              [String(f.measured || "—"), "Markets measured live"]
            ].map(([v, l]) => (
              <div key={l}>
                <div className="serif num" style={{ fontSize: "clamp(26px, 3.6vw, 46px)", lineHeight: 1 }}>{v}</div>
                <div style={{ fontSize: 13, color: "var(--muted)", marginTop: 4, lineHeight: 1.35 }}>{l}</div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 2. Logo strip */}
      <section aria-label="Works with" style={{ position: "relative", zIndex: 1, padding: "22px 0 6px" }}>
        <div style={{ overflow: "hidden", WebkitMaskImage: "linear-gradient(90deg, transparent, #000 10%, #000 90%, transparent)", maskImage: "linear-gradient(90deg, transparent, #000 10%, #000 90%, transparent)" }}>
          <div style={{ display: "flex", gap: 48, width: "max-content", animation: "marquee 34s linear infinite", padding: "8px 0" }}>
            {[...ecosystem, ...ecosystem].map((n, i) => (
              <div key={i} style={{ display: "flex", alignItems: "center", gap: 10, flexShrink: 0, opacity: 0.85 }}>
                <Logo name={n} size={28} /><span style={{ fontSize: 17, fontWeight: 600, letterSpacing: "-0.02em" }}>{n}</span>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 3. Three pillars */}
      <section id="products" className="wrap" style={{ position: "relative", zIndex: 1, paddingTop: "clamp(56px, 8vw, 110px)", paddingBottom: "clamp(40px, 6vw, 80px)" }}>
        <div style={{ display: "flex", flexDirection: "column", gap: 12, maxWidth: 720, marginBottom: 26 }}>
          {LBL_NUM("01", "What you can do")}
          <h2 className="serif" style={{ margin: 0, fontSize: "clamp(38px, 5.2vw, 72px)", lineHeight: 0.96 }}>Borrow better. <em className="grad">Stay safe.</em> Earn more.</h2>
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 300px), 1fr))", gap: 14 }}>
          {/* Borrow */}
          <Link href="/app/borrow" className="lift" style={{ position: "relative", overflow: "hidden", background: "var(--navy)", color: "#fff", borderRadius: 26, padding: "clamp(20px, 2.6vw, 28px)", display: "flex", flexDirection: "column", gap: 14, textDecoration: "none" }}>
            <div className="blob" style={{ width: 240, height: 240, right: -80, top: -100, background: "conic-gradient(from 200deg, #22B39A, #8C82FF, #22B39A)", opacity: 0.4 }} />
            <div style={{ position: "relative", display: "flex", justifyContent: "space-between", alignItems: "center" }}><span className="label" style={{ color: "var(--foam)" }}>Borrow</span><Icon name="arrow" size={18} /></div>
            <div className="serif" style={{ position: "relative", fontSize: "clamp(28px, 2.8vw, 36px)", lineHeight: 1.02 }}>Every lender raced. The cheapest wins.</div>
            <div style={{ position: "relative", display: "flex", flexDirection: "column", gap: 6, marginTop: "auto" }}>
              {f.quotes.map((q, i) => (
                <div key={q.lender.id} style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 12px", borderRadius: 14, background: i === 0 ? "rgba(34,179,154,0.22)" : "rgba(255,255,255,0.07)", boxShadow: i === 0 ? "inset 0 0 0 1.5px #22B39A" : "none" }}>
                  <Logo name={q.lender.name} size={26} /><span style={{ flexGrow: 1, fontSize: 14.5, fontWeight: 600 }}>{q.lender.name}</span><span className="num" style={{ fontSize: 14.5, fontWeight: 600 }}>{pct(q.borrowApy / 100)}</span>
                </div>
              ))}
              <div style={{ fontSize: 12, color: "#A9B4CC" }}>Live USDC borrow APY against HYPE · split big loans across lenders</div>
            </div>
          </Link>
          {/* Protect & automate */}
          <Link href="/app/automations" className="card lift" style={{ borderRadius: 26, padding: "clamp(20px, 2.6vw, 28px)", display: "flex", flexDirection: "column", gap: 14, textDecoration: "none", color: "var(--ink)" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}><span className="label">Protect &amp; automate</span><Icon name="arrow" size={18} /></div>
            <div className="serif" style={{ fontSize: "clamp(28px, 2.8vw, 36px)", lineHeight: 1.02 }}>Loans that look after themselves.</div>
            <ul style={{ margin: 0, paddingLeft: 18, fontSize: 14.5, lineHeight: 1.6, color: "var(--ink-2)", display: "flex", flexDirection: "column", gap: 3 }}>
              <li>Auto-protect brings health back to your target before liquidation</li>
              <li>Stop-loss and take-profit close the loan at your price</li>
              <li>Auto-refinance moves it when another lender is cheaper</li>
              <li>Move, swap or close a loan in one transaction</li>
            </ul>
            <div style={{ marginTop: "auto", display: "flex", alignItems: "center", gap: 6 }}>{["HyperLend", "HypurrFi", "Felix", "Morpho"].map((n) => <Logo key={n} name={n} size={26} />)}<span style={{ fontSize: 12, color: "var(--muted)", marginLeft: 6 }}>your limits, enforced on-chain</span></div>
          </Link>
          {/* Earn */}
          <Link href="/app/earn" className="card lift" style={{ borderRadius: 26, padding: "clamp(20px, 2.6vw, 28px)", display: "flex", flexDirection: "column", gap: 14, textDecoration: "none", color: "var(--ink)" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}><span className="label">Earn</span><Icon name="arrow" size={18} /></div>
            <div className="serif" style={{ fontSize: "clamp(28px, 2.8vw, 36px)", lineHeight: 1.02 }}>Real yield, from your own wallet.</div>
            <div style={{ display: "flex", flexDirection: "column", gap: 6, marginTop: "auto" }}>
              {[
                ["Kinetiq", "kHYPE staking", f.stakeApy != null ? pct(f.stakeApy / 100, 2) : "—"],
                ["Pendle", f.fixed ? `Fixed PT-${f.fixed.name}` : "Fixed yield", f.fixed ? pct(f.fixed.fixedApy / 100, 2) : "—"],
                ["Hyperliquid", "HYPE funding, delta-neutral", f.hype ? pct(f.hype.fundingApr) : "—"]
              ].map(([logo, l, v]) => (
                <div key={l} style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 12px", borderRadius: 14, background: "var(--surface-2)" }}>
                  <Logo name={logo} size={24} /><span style={{ flexGrow: 1, fontSize: 14, fontWeight: 600 }}>{l}</span><span className="num" style={{ fontSize: 14, fontWeight: 600, color: "var(--aqua-deep)" }}>{v}</span>
                </div>
              ))}
              <div style={{ fontSize: 12, color: "var(--muted)" }}>Plus pools and curated Morpho and Felix vaults, side by side.</div>
            </div>
          </Link>
        </div>
      </section>

      {/* 4. Why it is different: depth, live */}
      <section id="risk" style={{ position: "relative", zIndex: 1, marginTop: "clamp(30px, 4vw, 60px)", background: "var(--navy-deep)", color: "#fff", overflow: "hidden" }}>
        <Landscape variant="dark" peakX={0.72} top={0.35} />
        <div className="wrap" style={{ position: "relative", paddingTop: "clamp(56px, 8vw, 110px)", paddingBottom: "clamp(56px, 8vw, 110px)", display: "flex", flexWrap: "wrap", gap: 40, alignItems: "center" }}>
          <div style={{ flex: "1 1 360px", display: "flex", flexDirection: "column", gap: 16 }}>
            {LBL_NUM("02", "Why it is different", true)}
            <h2 className="serif" style={{ margin: 0, fontSize: "clamp(38px, 5.2vw, 72px)", lineHeight: 0.95 }}>Limits from <em style={{ color: "var(--foam)" }}>real</em> depth, not just a price.</h2>
            <p style={{ margin: 0, fontSize: 16.5, lineHeight: 1.6, color: "#A9B4CC", maxWidth: 460 }}>Most lending breaks when liquidity is thin: the oracle says the price is fine, but nobody is there to buy the collateral. Amphora reads how much the HyperCore order book can really absorb and sets every limit from it.</p>
            <ol style={{ margin: 0, padding: 0, listStyle: "none", display: "flex", flexDirection: "column", gap: 10 }}>
              {[["Measure", "bids within 2% of the price, every few minutes"], ["Score", "deep, moderate, thin or too thin"], ["Limit", "safe LTV from that depth, never above 70%"]].map(([t, d], i) => (
                <li key={t} style={{ display: "flex", gap: 12, alignItems: "baseline", fontSize: 15 }}><span className="num" style={{ color: "var(--foam)", fontSize: 13 }}>{String(i + 1).padStart(2, "0")}</span><span><b>{t}</b> <span style={{ color: "#A9B4CC" }}>{d}</span></span></li>
              ))}
            </ol>
            <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
              <Link href="/app/markets" className="btn btn-light">Explore markets <Icon name="arrow" size={16} /></Link>
              <Link href="/docs/risk-engine" className="btn" style={{ color: "#fff", boxShadow: "inset 0 0 0 1.5px rgba(255,255,255,0.4)" }}>How it works</Link>
            </div>
          </div>
          <div style={{ flex: "1 1 400px", background: "rgba(255,255,255,0.06)", borderRadius: 24, padding: "8px 20px", boxShadow: "inset 0 0 0 1px rgba(255,255,255,0.1)", backdropFilter: "blur(12px)" }}>
            {f.rows.length === 0 && <div style={{ padding: 20, color: "#A9B4CC" }}>Live data is loading. Refresh in a moment.</div>}
            {f.rows.map((r, i) => {
              const d2 = r.depth.find((d) => d.band === 0.02)?.bidUsd ?? 0;
              return (
                <Link key={r.coin} href={`/app/markets/${r.coin}`} style={{ display: "flex", alignItems: "center", gap: 12, padding: "14px 0", borderTop: i ? "1px solid rgba(255,255,255,0.08)" : 0, textDecoration: "none", color: "#fff" }}>
                  <div style={{ flex: "1 1 100px" }}><div style={{ fontSize: 15.5, fontWeight: 600 }}>{r.coin}</div><div className="num" style={{ fontSize: 12, color: "#A9B4CC" }}>{usd(d2, true)} at −2%</div></div>
                  <div style={{ flex: "2 1 120px", height: 8, borderRadius: 4, background: "rgba(255,255,255,0.1)" }}><div className="bar-fill" style={{ width: `${(r.safeLtv / 0.7) * 100}%`, background: r.tier === "Thin" ? "var(--warn)" : r.tier === "Too thin" ? "var(--risk)" : "var(--aqua)" }} /></div>
                  <div className="num" style={{ width: 48, textAlign: "right", fontWeight: 600 }}>{r.safeLtv ? pct(r.safeLtv, 0) : "—"}</div>
                  <span className={`pill ${tierPill(r.tier)} hide-sm`}>{r.tier}</span>
                </Link>
              );
            })}
            <div style={{ fontSize: 12, color: "#A9B4CC", padding: "6px 0 10px" }}>Safe LTV per market, live</div>
          </div>
        </div>
      </section>

      {/* 5. Safety */}
      <section id="security" className="wrap" style={{ position: "relative", zIndex: 1, paddingTop: "clamp(56px, 8vw, 110px)", paddingBottom: "clamp(30px, 4vw, 60px)" }}>
        <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "flex-end", gap: 16, marginBottom: 22 }}>
          <div style={{ display: "flex", flexDirection: "column", gap: 12, maxWidth: 640 }}>
            {LBL_NUM("03", "Safety")}
            <h2 className="serif" style={{ margin: 0, fontSize: "clamp(38px, 5vw, 68px)", lineHeight: 0.96 }}>Built to be <em className="grad">boring</em> where it matters.</h2>
          </div>
          <Link href="/security" className="btn btn-ghost">Security details <Icon name="arrow" size={16} /></Link>
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 230px), 1fr))", gap: 12 }}>
          {[
            ["lock", "Your funds stay with the lender", "Loans settle on HyperLend, HypurrFi, Felix or Morpho. Amphora's contracts hold nothing between transactions."],
            ["refresh", "Your rules, on-chain", "Keepers can only act at your trigger and inside your price limit. Turn anything off in one tap."],
            ["markets", "Revoke in one place", "Every permission you gave, listed live with a Revoke button."],
            ["code", "Open and tested", "Public code, 240 tests, fuzzing, static analysis, multisig ownership."]
          ].map(([ic, t, d]) => (
            <div key={t} className="card" style={{ padding: "18px 18px 20px", display: "flex", flexDirection: "column", gap: 10 }}>
              <span aria-hidden style={{ width: 40, height: 40, borderRadius: 12, background: "#E3F5F1", color: "var(--aqua-deep)", display: "flex", alignItems: "center", justifyContent: "center" }}><Icon name={ic} size={19} /></span>
              <div style={{ fontSize: 17, fontWeight: 650, letterSpacing: "-0.01em" }}>{t}</div>
              <div style={{ fontSize: 14.5, lineHeight: 1.55, color: "var(--ink-2)" }}>{d}</div>
            </div>
          ))}
        </div>
      </section>

      {/* 6. FAQ */}
      <section className="wrap" style={{ position: "relative", zIndex: 1, paddingTop: "clamp(46px, 6vw, 90px)", paddingBottom: "clamp(30px, 4vw, 60px)", display: "flex", flexWrap: "wrap", gap: 32 }}>
        <div style={{ flex: "1 1 280px", display: "flex", flexDirection: "column", gap: 10 }}>
          {LBL_NUM("04", "FAQ")}
          <h2 className="serif" style={{ margin: 0, fontSize: "clamp(38px, 5vw, 64px)", lineHeight: 0.96 }}>Questions, <em className="grad">answered.</em></h2>
          <Link href="/help" style={{ fontSize: 15, color: "var(--aqua-deep)", fontWeight: 600, textDecoration: "none", marginTop: 6 }}>More in the Help center →</Link>
        </div>
        <div style={{ flex: "1.4 1 460px", display: "flex", flexDirection: "column", gap: 10 }}>
          {FAQ.map(([q, a]) => (
            <details key={q} className="card" style={{ padding: 0 }}>
              <summary style={{ listStyle: "none", cursor: "pointer", padding: "18px 20px", fontSize: 16.5, fontWeight: 600, minHeight: 44, display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
                {q}<span className="faq-plus" aria-hidden style={{ fontSize: 22, color: "var(--aqua-deep)" }}>+</span>
              </summary>
              <div style={{ padding: "0 20px 18px", fontSize: 15, lineHeight: 1.6, color: "var(--ink-2)" }}>{a}</div>
            </details>
          ))}
        </div>
      </section>

      {/* Closing call to action */}
      <section className="wrap" style={{ position: "relative", zIndex: 1, paddingTop: "clamp(40px, 6vw, 80px)", paddingBottom: "clamp(50px, 7vw, 90px)", display: "flex", flexWrap: "wrap", alignItems: "flex-end", justifyContent: "space-between", gap: 20 }}>
        <h2 className="serif" style={{ margin: 0, fontSize: "clamp(40px, 6vw, 76px)", lineHeight: 0.95 }}>Fill your <em className="grad">vessel.</em></h2>
        <Link href="/app" className="btn btn-dark" style={{ minHeight: 54, padding: "0 26px", fontSize: 16 }}>Open app <Icon name="arrow" size={17} /></Link>
      </section>

      {/* Footer */}
      <footer style={{ position: "relative", zIndex: 1, background: "#0B1424", color: "rgba(255,255,255,0.86)" }}>
        <div className="wrap" style={{ paddingTop: "clamp(40px, 6vw, 72px)", paddingBottom: 28, display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 260px), 1fr))", gap: "36px 48px" }}>
          <div style={{ display: "flex", flexDirection: "column", gap: 14, maxWidth: 320 }}>
            <Link href="/" aria-label="Amphora home" style={{ display: "flex", alignItems: "center", gap: 8, textDecoration: "none", color: "#fff" }}><Mark size={26} id="ft" /><span style={{ fontFamily: "var(--brand)", fontWeight: 600, fontSize: 22, letterSpacing: "-0.02em", color: "#fff" }}>amphora<span style={{ color: "#1FB5A6" }}>.</span></span></Link>
            <p style={{ margin: 0, fontSize: 14, lineHeight: 1.6, color: "rgba(255,255,255,0.62)" }}>Credit that knows the market: the best rate across every lender in the Hyperliquid stack, limits from real order-book depth, and loans that look after themselves.</p>
            <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
              <Link href="/status" style={{ display: "inline-flex", alignItems: "center", gap: 8, padding: "6px 10px", border: "1px solid rgba(255,255,255,0.18)", borderRadius: 6, fontFamily: "var(--mono)", fontSize: 11, letterSpacing: "0.08em", color: "#fff", textDecoration: "none" }}><span aria-hidden style={{ width: 7, height: 7, borderRadius: 4, background: "#2FD3A5" }} />LIVE STATUS</Link>
              <a href="https://github.com/AmphoraMarkets/Amphora" aria-label="GitHub" style={{ width: 34, height: 34, display: "inline-flex", alignItems: "center", justifyContent: "center", border: "1px solid rgba(255,255,255,0.18)", borderRadius: 6, color: "#fff" }}>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden><path d="M12 .5a11.5 11.5 0 0 0-3.64 22.41c.58.1.79-.25.79-.56v-2c-3.2.7-3.88-1.37-3.88-1.37-.53-1.33-1.28-1.69-1.28-1.69-1.05-.71.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.77 2.71 1.26 3.37.96.1-.75.4-1.26.73-1.55-2.55-.29-5.24-1.28-5.24-5.69 0-1.26.45-2.29 1.19-3.09-.12-.29-.52-1.46.11-3.05 0 0 .97-.31 3.17 1.18a11 11 0 0 1 5.77 0c2.2-1.49 3.17-1.18 3.17-1.18.63 1.59.23 2.76.11 3.05.74.8 1.19 1.83 1.19 3.09 0 4.42-2.7 5.39-5.26 5.68.41.36.78 1.06.78 2.14v3.17c0 .31.21.67.8.56A11.5 11.5 0 0 0 12 .5Z" /></svg>
              </a>
            </div>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(128px, 1fr))", gap: "28px 24px" }}>
            {FOOTER.map(([title, links]) => (
              <nav key={title} aria-label={title} style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                <span style={{ fontFamily: "var(--mono)", fontSize: 11, letterSpacing: "0.1em", textTransform: "uppercase", color: "rgba(255,255,255,0.45)", marginBottom: 8 }}>{title}</span>
                {links.map(([label, href]) => href.startsWith("http")
                  ? <a key={href} href={href} style={FOOT_LINK}>{label}</a>
                  : <Link key={href} href={href} style={FOOT_LINK}>{label}</Link>)}
              </nav>
            ))}
          </div>
        </div>
        <div className="wrap" style={{ borderTop: "1px solid rgba(255,255,255,0.1)", paddingTop: 16, paddingBottom: 28, display: "flex", flexWrap: "wrap", gap: "8px 18px", fontFamily: "var(--mono)", fontSize: 11, letterSpacing: "0.08em", textTransform: "uppercase", color: "rgba(255,255,255,0.45)" }}>
          <span>© {new Date().getFullYear()} Amphora</span><span>Not investment advice</span>
          <a href="https://elysium.kinetiq.xyz/explorer" style={{ color: "inherit", textDecoration: "none" }}>Elysium explorer</a>
          <Link href="/security" style={{ color: "inherit", textDecoration: "none" }}>Report a bug</Link>
        </div>
      </footer>
    </div>
    </>
  );
}
