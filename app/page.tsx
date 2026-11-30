import { SITE } from "@/lib/site";
import Link from "next/link";
import { Mark, Wordmark } from "@/components/Mark";
import { Icon } from "@/components/Icon";
import { Logo } from "@/components/Logo";
import Landscape from "@/components/Landscape";
import SmoothScroll from "@/components/SmoothScroll";
import HeroVessel from "@/components/landing/HeroVessel";
import Story from "@/components/landing/Story";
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
  <div className="label" style={{ display: "flex", gap: 14, alignItems: "center", color: dark ? "var(--foam)" : undefined }}>
    <span className="num" style={{ color: dark ? "var(--foam)" : "#1FB5A6" }}>{n}</span>
    <span style={{ width: 40, height: 1, background: dark ? "var(--foam)" : "var(--ink)" }} />
    {text}
  </div>
);

const FAQ = [
            ["Does Amphora hold my funds?", "On routed loans, no. Your loan settles directly on the lender you choose. Only deposits into Amphora pools would sit in Amphora contracts, and those open after review."],
            ["How is safe LTV calculated?", "From live HyperCore order-book depth: the bid liquidity within 2% of mid is mapped onto a loan-to-value curve, capped at 70%. Markets with less than $20k of depth are not borrowable."],
            ["Where do the borrow rates come from?", "Live lender data for HyperLend, HypurrFi and Felix, refreshed every few minutes. Hock’s fixed-term loans are quoted on Hock itself."],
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

const FOOT_LINK: React.CSSProperties = { color: "var(--ink-2)", textDecoration: "none", padding: "4px 0", minHeight: 28, display: "inline-flex", alignItems: "center" };
/** Footer, grouped so nobody has to scan one 36-link column. */
const FOOTER: [string, [string, string][]][] = [
  ["Product", [["Borrow", "/app/borrow"], ["Earn", "/app/earn"], ["Markets", "/app/markets"], ["Amphora vault", "/vault"], ["Treasury mode", "/treasury"], ["Safe App", "/safe"]]],
  ["Risk data", [["Liquidation radar", "/radar"], ["Liquidation map", "/liquidation-map"], ["Safety grades", "/grades"], ["Lender X-ray", "/lenders"], ["Vault X-ray", "/vaults"], ["Morpho markets", "/morpho"], ["Oracle monitor", "/oracles"], ["Bad debt", "/bad-debt"], ["Real yield", "/real-yield"], ["Felix redemptions", "/redemptions"], ["Curators", "/curators"], ["Liquidators", "/liquidators"], ["Risk sandbox", "/sandbox"]]],
  ["Watch", [["Parameter changes", "/changes"], ["Pending changes", "/pending"], ["Incidents", "/incidents"], ["Weekly report", "/state"], ["Revenue", "/revenue"], ["Numbers", "/numbers"], ["Badges", "/badges"]]],
  ["Developers", [["Developer portal", "/developers"], ["Docs", "/docs"], ["Risk API", "/docs/api"], ["Live stream", "/stream"], ["Webhooks", "/webhooks"], ["MCP server", "/mcp"], ["Widget", "/widget"], ["Data hub", "/data"], ["GitHub", "https://github.com/AmphoraMarkets/amphora"]]],
  ["Amphora", [["Help center", "/help"], ["What's new", "/changelog"], ["Status", "/status"], ["Security", "/security"], ["Elysium explorer", "https://elysium.kinetiq.xyz/explorer"]]]
];

const AUTOPILOT: { ic: string; t: string; items: string[] }[] = [
  { ic: "lock", t: "Protect", items: ["Auto-protect sells just enough collateral to bring health back to your target", "Stop-loss and take-profit close the whole loan at your price", "Soft liquidation instead of the full penalty on Morpho"] },
  { ic: "swap", t: "Move", items: ["Swap the debt token without closing the loan", "Move a loan to a cheaper lender in one transaction", "Hand a loan to another wallet, or close it with its own collateral"] },
  { ic: "refresh", t: "Automate", items: ["Auto-refinance when another lender is cheaper by your margin", "Rate orders: borrow only at or under your rate", "Auto-yield between your vaults, and repay a loan from its yield"] }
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
      <header style={{ position: "sticky", top: 12, zIndex: 20, padding: "0 12px" }}>
        <div className="glass" style={{ maxWidth: 980, margin: "0 auto", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, minHeight: 60, padding: "0 8px 0 18px", borderRadius: 999 }}>
          <Link href="/" aria-label="Amphora home" style={{ display: "flex", alignItems: "center", gap: 8, textDecoration: "none" }}>
            <Mark size={26} id="nv" /><Wordmark size={23} />
          </Link>
          <nav style={{ display: "flex", alignItems: "center", gap: 26, fontSize: 15, fontWeight: 500 }}>
            <span className="hide-sm" style={{ display: "flex", gap: 26 }}>
              <a href="#products" style={{ color: "var(--ink-2)", textDecoration: "none" }}>Product</a><a href="#features" style={{ color: "var(--ink-2)", textDecoration: "none" }}>Tools</a>
              <a href="#risk" style={{ color: "var(--ink-2)", textDecoration: "none" }}>Risk</a>
              <a href="#security" style={{ color: "var(--ink-2)", textDecoration: "none" }}>Security</a>
              <Link href="/docs" style={{ color: "var(--ink-2)", textDecoration: "none" }}>Docs</Link>
              <Link href="/help" style={{ color: "var(--ink-2)", textDecoration: "none" }}>Help</Link>
            </span>
            <Link href="/app" className="btn btn-dark" style={{ minHeight: 46, padding: "0 20px" }}>Launch app <Icon name="arrow" size={16} /></Link>
          </nav>
        </div>
      </header>

      {/* Hero */}
      <section style={{ position: "relative", zIndex: 1, marginTop: -72, paddingTop: "clamp(120px, 14vw, 170px)", overflow: "hidden" }}>
        <Landscape variant="light" />
        <div aria-hidden style={{ position: "absolute", inset: 0, background: "radial-gradient(ellipse at 50% 28%, rgba(247,250,250,0.95) 0%, rgba(247,250,250,0.6) 36%, rgba(247,250,250,0) 64%)" }} />
        {[[16, 14, 1, 9], [26, 28, 4, 11], [10, 42, 2, 8], [20, 58, 5, 12], [12, 70, 3, 9], [30, 84, 6, 13], [14, 92, 2, 10]].map(([s, x, d, du], i) => (
          <div key={i} className="bub" style={{ width: s, height: s, left: `${x}%`, bottom: 120, animationDelay: `-${d}s`, animationDuration: `${du}s` }} />
        ))}
        <div className="wrap" style={{ position: "relative", display: "flex", flexDirection: "column", alignItems: "center", textAlign: "center", gap: 22 }}>
          <div className="rise glass" style={{ display: "inline-flex", alignItems: "center", gap: 8, borderRadius: 999, padding: "7px 14px", fontSize: 14, fontWeight: 600, color: "var(--aqua-deep)" }}>
            <span className="dot-live" />Live on Elysium · Hyperliquid L2
          </div>
          <h1 className="serif rise" style={{ margin: 0, fontSize: "clamp(58px, 9.6vw, 140px)", lineHeight: 0.9, maxWidth: 1050, animationDelay: ".08s" }}>
            Credit that <em className="grad">knows</em> the market.
          </h1>
          <p className="rise" style={{ margin: 0, fontSize: "clamp(17px, 1.5vw, 20px)", lineHeight: 1.55, color: "var(--ink-2)", maxWidth: 560, animationDelay: ".16s" }}>
            The best rate across every lender in the Hyperliquid stack, with limits set by real order-book depth. Earn without giving up custody.
          </p>
          <div className="rise" style={{ display: "flex", gap: 12, flexWrap: "wrap", justifyContent: "center", animationDelay: ".24s" }}>
            <Link href="/app" className="btn btn-dark" style={{ minHeight: 56, padding: "0 30px", fontSize: 17 }}>Launch app <Icon name="arrow" size={18} /></Link>
            <Link href="/app?demo=1" className="btn btn-ghost glass" style={{ minHeight: 56, padding: "0 26px", fontSize: 17 }}>Try the demo</Link>
            <Link href="/app/start" className="btn btn-ghost glass" style={{ minHeight: 56, padding: "0 30px", fontSize: 17 }}>New here? Start</Link>
          </div>

          <div style={{ position: "relative", width: "100%", maxWidth: 900, height: "clamp(440px, 48vw, 580px)", marginTop: 6 }}>
            <div aria-hidden style={{ position: "absolute", left: "50%", top: "50%", width: 460, height: 460, transform: "translate(-50%, -50%)", borderRadius: "50%", background: "conic-gradient(from 200deg, rgba(92,225,214,0.55), rgba(201,195,255,0.6), rgba(255,255,255,0.15), rgba(92,225,214,0.55))", filter: "blur(36px)" }} />
            <div style={{ position: "absolute", inset: 0 }}><HeroVessel size={560} fill={0.62} /></div>

            <div className="glass float" style={{ position: "absolute", left: 0, top: "10%", textAlign: "left", borderRadius: 20, padding: "14px 16px", animationDelay: "-1.5s" }}>
              <div style={{ fontSize: 12, color: "var(--muted)" }}>Best route · USDC vs HYPE</div>
              <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 6 }}>
                {f.best ? <><Logo name={f.best.lender.name} size={26} /><span style={{ fontSize: 15, fontWeight: 600 }}>{f.best.lender.name}</span><span className="num" style={{ fontSize: 15, fontWeight: 600, color: "var(--aqua-deep)" }}>{pct(f.best.borrowApy / 100)}</span></> : <span style={{ fontSize: 15, fontWeight: 600 }}>Comparing lenders…</span>}
              </div>
            </div>
            <div className="glass float hide-sm" style={{ position: "absolute", right: "2%", top: "30%", textAlign: "left", borderRadius: 20, padding: "14px 16px", width: 176, animationDelay: "-3s" }}>
              <div style={{ fontSize: 12, color: "var(--muted)" }}>HYPE safe LTV · live</div>
              <div className="num" style={{ fontSize: 24, fontWeight: 600, margin: "2px 0 8px" }}>{f.hype ? pct(f.hype.safeLtv, 0) : "—"}</div>
              <div className="bar-track" style={{ height: 6 }}><div style={{ height: 6, width: `${(f.hype?.safeLtv ?? 0) * 100}%`, borderRadius: 3, background: "var(--aqua)" }} /></div>
            </div>
            <div className="glass float" style={{ position: "absolute", left: "4%", bottom: "16%", textAlign: "left", borderRadius: 20, padding: "14px 16px", animationDelay: "-4.5s" }}>
              <div style={{ fontSize: 12, color: "var(--muted)" }}>HYPE depth at −2%</div>
              <div className="num" style={{ fontSize: 22, fontWeight: 600 }}>{hypeD2 ? usd(hypeD2, true) : "—"}</div>
            </div>
            <div className="glass float hide-sm" style={{ position: "absolute", right: "9%", bottom: "8%", borderRadius: 20, padding: "12px 14px", display: "flex", alignItems: "center", gap: 10, animationDelay: "-2.2s" }}>
              <span style={{ width: 30, height: 30, borderRadius: "50%", background: "#DDF5EF", color: "var(--aqua-ink)", display: "flex", alignItems: "center", justifyContent: "center" }}><Icon name="lock" size={16} /></span>
              <span style={{ fontSize: 14, fontWeight: 600 }}>Non-custodial routes</span>
            </div>
          </div>
        </div>

        <div style={{ position: "relative", borderTop: "1px solid rgba(20,33,61,0.08)", background: "rgba(255,255,255,0.72)", backdropFilter: "blur(10px)" }}>
          <div className="wrap" style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", gap: 24, paddingTop: 28, paddingBottom: 28 }}>
            {[
              ["4", "Lenders compared"],
              ["100", "ms Elysium blocks"],
              [String(f.measured || "—"), "Markets measured live"],
              ["0", "Funds held on routed loans"]
            ].map(([v, l]) => (
              <div key={l} style={{ flex: "1 1 160px" }}>
                <div className="serif" style={{ fontSize: "clamp(40px, 4.6vw, 60px)", lineHeight: 1 }}>{v}</div>
                <div style={{ fontSize: 14, color: "var(--muted)", marginTop: 4 }}>{l}</div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Ecosystem marquee */}
      <section style={{ position: "relative", zIndex: 1, padding: "30px 0 10px" }}>
        <div className="wrap" style={{ display: "flex", alignItems: "center", gap: 18, marginBottom: 14 }}>
          <span className="label">Routes across the Hyperliquid stack</span>
          <span style={{ flexGrow: 1, height: 1, background: "var(--line)" }} />
        </div>
        <div style={{ overflow: "hidden", WebkitMaskImage: "linear-gradient(90deg, transparent, #000 10%, #000 90%, transparent)", maskImage: "linear-gradient(90deg, transparent, #000 10%, #000 90%, transparent)" }}>
          <div style={{ display: "flex", gap: 56, width: "max-content", animation: "marquee 34s linear infinite", padding: "8px 0" }}>
            {[...ecosystem, ...ecosystem].map((n, i) => (
              <div key={i} style={{ display: "flex", alignItems: "center", gap: 10, flexShrink: 0 }}>
                <Logo name={n} size={34} /><span style={{ fontSize: 20, fontWeight: 600, letterSpacing: "-0.02em" }}>{n}</span>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Products bento */}
      <section id="products" className="wrap" style={{ position: "relative", zIndex: 1, paddingTop: "clamp(60px, 8vw, 120px)", paddingBottom: "clamp(40px, 6vw, 90px)" }}>
        <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "flex-end", gap: 20, marginBottom: 28 }}>
          <div style={{ display: "flex", flexDirection: "column", gap: 12, maxWidth: 640 }}>
            {LBL_NUM("01", "One vessel, three products")}
            <h2 className="serif" style={{ margin: 0, fontSize: "clamp(40px, 5.4vw, 76px)", lineHeight: 0.96 }}>Borrow, earn and <em className="grad">measure</em> in one place.</h2>
          </div>
          <Link href="/app" className="btn btn-ghost">Open the app <Icon name="arrow" size={16} /></Link>
        </div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 16 }}>
          <Link href="/app/borrow" className="lift" style={{ flex: "1.4 1 420px", position: "relative", overflow: "hidden", background: "var(--navy)", color: "#fff", borderRadius: 32, padding: "clamp(24px, 3vw, 36px)", display: "flex", flexDirection: "column", gap: 20, textDecoration: "none", minHeight: 440 }}>
            <div className="blob" style={{ width: 280, height: 280, right: -80, top: -100, background: "conic-gradient(from 200deg, #22B39A, #8C82FF, #22B39A)", opacity: 0.45 }} />
            <div style={{ position: "relative", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <span className="label" style={{ color: "var(--foam)" }}>Borrow</span>
              <span style={{ width: 40, height: 40, borderRadius: "50%", background: "rgba(255,255,255,0.12)", display: "flex", alignItems: "center", justifyContent: "center" }}><Icon name="arrow" size={18} /></span>
            </div>
            <div className="serif" style={{ position: "relative", fontSize: "clamp(32px, 3.4vw, 46px)", lineHeight: 1.02, maxWidth: 420 }}>Every lender raced. The <em style={{ color: "var(--foam)" }}>cheapest</em> wins.</div>
            <div style={{ position: "relative", marginTop: "auto", display: "flex", flexDirection: "column", gap: 8 }}>
              {(f.quotes.length ? f.quotes : []).map((q, i) => (
                <div key={q.lender.id} style={{ display: "flex", alignItems: "center", gap: 12, padding: "12px 14px", borderRadius: 16, background: i === 0 ? "rgba(34,179,154,0.22)" : "rgba(255,255,255,0.07)", boxShadow: i === 0 ? "inset 0 0 0 1.5px #22B39A" : "none" }}>
                  <Logo name={q.lender.name} size={30} />
                  <span style={{ flexGrow: 1, fontSize: 15, fontWeight: 600 }}>{q.lender.name}</span>
                  <span className="num" style={{ fontSize: 15, fontWeight: 600 }}>{pct(q.borrowApy / 100)}</span>
                </div>
              ))}
              <div style={{ fontSize: 12, color: "#A9B4CC" }}>Live USDC borrow APY against HYPE</div>
            </div>
          </Link>
          <div style={{ flex: "1 1 320px", display: "flex", flexDirection: "column", gap: 16 }}>
            <Link href="/app/earn" className="card lift" style={{ flex: 1, borderRadius: 32, padding: 28, display: "flex", flexDirection: "column", gap: 14, textDecoration: "none" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}><span className="label">Earn</span><Icon name="arrow" size={18} /></div>
              <div className="serif" style={{ fontSize: 32, lineHeight: 1.02 }}>Real yield, <em>your</em> wallet.</div>
              <div style={{ marginTop: "auto", display: "flex", alignItems: "flex-end", justifyContent: "space-between", gap: 12 }}>
                <div>
                  <div style={{ fontSize: 12, color: "var(--muted)" }}>HYPE funding now (annualized)</div>
                  <div className="num" style={{ fontSize: 40, fontWeight: 600, color: "var(--aqua-deep)", lineHeight: 1.1 }}>{f.hype ? pct(f.hype.fundingApr) : "—"}</div>
                </div>
                <div aria-hidden style={{ display: "flex", flexDirection: "column", gap: 5, width: 90 }}>
                  <div className="bar-fill" style={{ height: 8 }} />
                  <div className="bar-fill" style={{ height: 8, background: "var(--risk)", animationDelay: "-1.6s" }} />
                </div>
              </div>
            </Link>
            <Link href="/app/markets" className="card lift" style={{ flex: 1, borderRadius: 32, padding: 28, display: "flex", flexDirection: "column", gap: 14, textDecoration: "none" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}><span className="label">Markets</span><Icon name="arrow" size={18} /></div>
              <div className="serif" style={{ fontSize: 32, lineHeight: 1.02 }}>Every token, <em>measured.</em></div>
              <div aria-hidden style={{ marginTop: "auto", display: "flex", alignItems: "flex-end", gap: 6, height: 64 }}>
                {(f.rows.length ? f.rows : []).map((r) => (
                  <div key={r.coin} title={r.coin} style={{ flex: 1, height: `${Math.max(8, r.safeLtv / 0.7 * 100)}%`, borderRadius: "6px 6px 2px 2px", background: r.tier === "Deep" ? "var(--aqua)" : r.tier === "Moderate" ? "#5CC7B8" : r.tier === "Thin" ? "var(--warn)" : "var(--risk)" }} />
                ))}
              </div>
            </Link>
          </div>
        </div>
      </section>


      {/* Everything else, already built */}
      <section id="features" className="wrap" style={{ position: "relative", zIndex: 1, paddingTop: "clamp(20px, 4vw, 60px)", paddingBottom: "clamp(40px, 6vw, 90px)" }}>
        {LBL_NUM("02", "Everything around the loan")}
        <h2 className="serif" style={{ margin: "14px 0 0", fontSize: "clamp(38px, 5vw, 68px)", lineHeight: 0.96, maxWidth: 820 }}>The tools you reach for <em className="grad">after</em> you borrow.</h2>
        <div className="num" style={{ display: "flex", flexWrap: "wrap", gap: 8, margin: "22px 0 18px" }}>
          {[
            f.best ? `Cheapest HYPE→USDC now ${pct(f.best.borrowApy / 100, 2)} · ${f.best.lender.name}` : null,
            f.stakeApy != null ? `kHYPE staking ${pct(f.stakeApy / 100, 2)}` : null,
            f.fixed ? `Fixed PT-${f.fixed.name} ${pct(f.fixed.fixedApy / 100, 2)}` : null,
            f.atRisk != null ? `${f.atRisk} big loans under 1.20 health` : null
          ].filter(Boolean).map((t) => <span key={t as string} className="pill" style={{ background: "var(--surface-2)", color: "var(--ink)", padding: "8px 14px", fontSize: 13 }}>{t}</span>)}
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(clamp(148px, 22vw, 250px), 1fr))", gap: 10 }}>
          {[
            ["warn", "Alerts on your phone", "Liquidation, price and Monday summary pushes. One tap opens the fix.", "/app"],
            ["borrow", "Repay with collateral", "No stablecoins on hand? Pay the loan down with what backs it, in safe steps.", "/app"],
            ["swap", "Swap collateral, keep the loan", "Move HYPE into kHYPE without closing your position.", "/app"],
            ["lock", "Fixed yield", "Pendle PTs lock today's rate until maturity.", "/app/earn"],
            ["earn", "Curated vaults + rotation", "Felix and Morpho vaults beside the pools, and a one-tap move when a better rate opens.", "/app/earn"],
            ["bridge", "Borrow to trade", "Send borrowed USDC straight to your Hyperliquid perps account.", "/app"],
            ["markets", "Price-drop stress test", "Drag HYPE down 30% and see which loans survive.", "/app"],
            ["search", "Watch any wallet", "Read-only health, interest and totals across all your wallets.", "/app/watch"],
            ["refresh", "Preview before you sign", "Every step is simulated first: what leaves, what arrives, or why it would fail.", "/app"],
            ["layers", "Liquidation radar", "Big loans near the edge and the latest liquidations, every 5 minutes.", "/radar"],
            ["code", "Public API & SDK", "Safe LTVs, routes, yields and wallet health for your own app or bot.", "/docs/api"],
            ["home", "In numbers", "Wallets, volume and the cheapest rate day by day, in public.", "/numbers"]
          ].map(([ic, t, d, href]) => (
            <Link key={t} href={href} className="card lift" style={{ padding: "clamp(13px, 2vw, 18px)", display: "flex", flexDirection: "column", gap: 8, textDecoration: "none", color: "var(--ink)" }}>
              <span aria-hidden style={{ width: 40, height: 40, borderRadius: 12, background: "#14213D", display: "flex", alignItems: "center", justifyContent: "center", color: "var(--foam)" }}><Icon name={ic} size={20} /></span>
              <span style={{ fontSize: "clamp(15px, 1.6vw, 18px)", fontWeight: 600, lineHeight: 1.25 }}>{t}</span>
              <span style={{ fontSize: "clamp(12.5px, 1.3vw, 14px)", lineHeight: 1.5, color: "var(--ink-2)" }}>{d}</span>
            </Link>
          ))}
        </div>
      </section>

      {/* Autopilot: protect, move, automate */}
      <section id="autopilot" className="wrap" style={{ position: "relative", zIndex: 1, paddingTop: "clamp(20px, 4vw, 60px)", paddingBottom: "clamp(40px, 6vw, 90px)" }}>
        {LBL_NUM("03", "Your loan, on autopilot")}
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", gap: 20, flexWrap: "wrap", margin: "14px 0 22px" }}>
          <h2 className="serif" style={{ margin: 0, fontSize: "clamp(38px, 5vw, 68px)", lineHeight: 0.96, maxWidth: 760 }}>Protect it, move it, <em className="grad">let it run.</em></h2>
          <div style={{ display: "flex", alignItems: "center", gap: 6 }} aria-label="Works with HyperLend, HypurrFi, Felix and Morpho">
            {["HyperLend", "HypurrFi", "Felix", "Morpho"].map((n) => <Logo key={n} name={n} size={34} />)}
          </div>
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(clamp(220px, 28vw, 340px), 1fr))", gap: 10 }}>
          {AUTOPILOT.map((c) => (
            <div key={c.t} className="card" style={{ padding: "clamp(16px, 2.2vw, 24px)", display: "flex", flexDirection: "column", gap: 12 }}>
              <span aria-hidden style={{ width: 44, height: 44, borderRadius: 13, background: "#14213D", display: "flex", alignItems: "center", justifyContent: "center", color: "var(--foam)" }}><Icon name={c.ic} size={22} /></span>
              <div className="serif" style={{ fontSize: "clamp(28px, 3vw, 36px)", lineHeight: 1.02 }}>{c.t}</div>
              <ul style={{ margin: 0, paddingLeft: 18, fontSize: 15, lineHeight: 1.6, color: "var(--ink-2)", display: "flex", flexDirection: "column", gap: 4 }}>
                {c.items.map((it) => <li key={it}>{it}</li>)}
              </ul>
            </div>
          ))}
        </div>
        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 12, marginTop: 18 }}>
          <p style={{ margin: 0, flex: "1 1 360px", fontSize: 15, lineHeight: 1.6, color: "var(--ink-2)" }}>Your limits live in the contract, not with us: the keeper can only act at your trigger, inside your price limit, and never takes funds. See everything that is on, and switch it off in one tap.</p>
          <Link href="/app/automations" className="btn btn-dark" style={{ minHeight: 48 }}>Your automations <Icon name="arrow" size={16} /></Link>
          <Link href="/docs/automation" className="btn btn-ghost" style={{ minHeight: 48 }}>How it works</Link>
        </div>
      </section>

      {/* How it works */}
      <section id="how" className="wrap" style={{ position: "relative", zIndex: 1, paddingTop: "clamp(40px, 6vw, 90px)", paddingBottom: "clamp(40px, 6vw, 90px)" }}>
        <div style={{ display: "flex", flexDirection: "column", gap: 12, marginBottom: 28, maxWidth: 720 }}>
          {LBL_NUM("04", "How it works")}
          <h2 className="serif" style={{ margin: 0, fontSize: "clamp(40px, 5.4vw, 76px)", lineHeight: 0.96 }}>Most lending breaks when liquidity is <em className="grad">thin.</em> Ours reads it.</h2>
          <p style={{ margin: 0, fontSize: 17, lineHeight: 1.6, color: "var(--ink-2)" }}>Other lenders trust an oracle price. Amphora checks how much the market can actually absorb, then sets every limit from it.</p>
        </div>
        <Story
          chapters={[
            {
              n: "01", title: "Compare every lender.", body: "One quote across HyperLend, HypurrFi, Felix and Hock. Rates and limits race side by side, and the cheapest route wins.",
              visual: (
                <span style={{ display: "flex", flexDirection: "column", gap: 6, marginTop: 6 }}>
                  {f.quotes.map((q, i) => (
                    <span key={q.lender.id} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", background: i === 0 ? "#DDF5EF" : "#F4F7F6", borderRadius: 12, padding: "8px 12px", fontSize: 13, fontWeight: 600 }}>
                      <span>{q.lender.name}</span><span className="num">{pct(q.borrowApy / 100)}</span>
                    </span>
                  ))}
                </span>
              )
            },
            {
              n: "02", title: "Borrow within real depth.", body: "A token can only back what its order book can absorb. Safe LTV is read live from HyperCore, so liquidations never hit an empty book.",
              visual: <span style={{ display: "flex", flexDirection: "column", gap: 6, marginTop: 6 }}>{[90, 68, 44].map((w, i) => <span key={w} className="bar-fill" style={{ display: "block", height: 8, width: `${w}%`, opacity: 1 - i * 0.2 }} />)}</span>
            },
            {
              n: "03", title: "Earn, keep custody.", body: "Run delta-neutral funding strategies straight from your own wallet, and supply to Amphora pools once they open. You sign every step.",
              visual: <span style={{ display: "flex", gap: 8, marginTop: 6, flexWrap: "wrap" }}><span style={{ background: "#DDF5EF", borderRadius: 12, padding: "8px 12px", fontSize: 13, fontWeight: 600 }}>HYPE funding <span className="num" style={{ color: "var(--aqua-deep)" }}>{f.hype ? pct(f.hype.fundingApr) : "—"}</span></span></span>
            }
          ]}
        />
      </section>

      {/* Risk engine dark band */}
      <section id="risk" style={{ position: "relative", zIndex: 1, marginTop: "clamp(40px, 6vw, 90px)", background: "var(--navy-deep)", color: "#fff", overflow: "hidden" }}>
        <Landscape variant="dark" peakX={0.72} top={0.35} />
        <div className="wrap" style={{ position: "relative", paddingTop: "clamp(70px, 9vw, 130px)", paddingBottom: "clamp(70px, 9vw, 130px)", display: "flex", flexWrap: "wrap", gap: 48, alignItems: "center" }}>
          <div style={{ flex: "1 1 380px", display: "flex", flexDirection: "column", gap: 18 }}>
            {LBL_NUM("05", "Risk engine", true)}
            <h2 className="serif" style={{ margin: 0, fontSize: "clamp(42px, 5.6vw, 80px)", lineHeight: 0.95 }}>Safe limits from <em style={{ color: "var(--foam)" }}>real</em> depth.</h2>
            <p style={{ margin: 0, fontSize: 17, lineHeight: 1.6, color: "#A9B4CC", maxWidth: 440 }}>Every market is scored live from the HyperCore order book. Thin markets get small limits, or none at all. Builders can use the same data through the open Risk API.</p>
            <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
              <Link href="/app/markets" className="btn btn-light">Explore markets <Icon name="arrow" size={16} /></Link>
              <Link href="/docs/api" className="btn" style={{ color: "#fff", boxShadow: "inset 0 0 0 1.5px rgba(255,255,255,0.4)" }}>Risk API docs</Link>
            </div>
          </div>
          <div style={{ flex: "1 1 420px", background: "rgba(255,255,255,0.06)", borderRadius: 28, padding: "10px 24px", boxShadow: "inset 0 0 0 1px rgba(255,255,255,0.1)", backdropFilter: "blur(12px)" }}>
            {f.rows.length === 0 && <div style={{ padding: 20, color: "#A9B4CC" }}>Live data is loading. Refresh in a moment.</div>}
            {f.rows.map((r, i) => {
              const d2 = r.depth.find((d) => d.band === 0.02)?.bidUsd ?? 0;
              return (
                <Link key={r.coin} href={`/app/markets/${r.coin}`} style={{ display: "flex", alignItems: "center", gap: 14, padding: "16px 0", borderTop: i ? "1px solid rgba(255,255,255,0.08)" : 0, textDecoration: "none", color: "#fff" }}>
                  <div style={{ flex: "1 1 110px" }}><div style={{ fontSize: 16, fontWeight: 600 }}>{r.coin}</div><div className="num" style={{ fontSize: 12, color: "#A9B4CC" }}>{usd(d2, true)} at −2%</div></div>
                  <div style={{ flex: "2 1 140px", height: 8, borderRadius: 4, background: "rgba(255,255,255,0.1)" }}><div className="bar-fill" style={{ width: `${(r.safeLtv / 0.7) * 100}%`, background: r.tier === "Thin" ? "var(--warn)" : r.tier === "Too thin" ? "var(--risk)" : "var(--aqua)" }} /></div>
                  <div className="num" style={{ width: 52, textAlign: "right", fontWeight: 600 }}>{r.safeLtv ? pct(r.safeLtv, 0) : "—"}</div>
                  <span className={`pill ${tierPill(r.tier)} hide-sm`}>{r.tier}</span>
                </Link>
              );
            })}
          </div>
        </div>
      </section>

      {/* Security */}
      <section id="security" className="wrap" style={{ position: "relative", zIndex: 1, paddingTop: "clamp(70px, 9vw, 130px)", paddingBottom: "clamp(30px, 4vw, 60px)" }}>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 40, alignItems: "flex-start" }}>
          <div style={{ flex: "1 1 300px", display: "flex", flexDirection: "column", gap: 12 }}>
            {LBL_NUM("06", "Security")}
            <h2 className="serif" style={{ margin: 0, fontSize: "clamp(40px, 5vw, 68px)", lineHeight: 0.96 }}>Built to be <em>boring</em> where it matters.</h2>
          </div>
          <div style={{ flex: "1.4 1 460px", display: "flex", flexDirection: "column" }}>
            {[
              ["01", "Non-custodial routing", "Routed loans settle directly on the lender you pick. Amphora never holds your collateral on those routes.", "lock"],
              ["02", "Guarded pools", "Amphora's own pools open only after an independent review, with small deposit caps that rise over time.", "markets"],
              ["03", "Open source", "The app, the risk engine and the contracts are public on GitHub. Verify, don’t trust.", "code"]
            ].map(([n, t, d, ic]) => (
              <div key={n} style={{ display: "flex", gap: 20, alignItems: "flex-start", padding: "26px 0", borderTop: "1px solid #DDE5E3" }}>
                <span className="num" style={{ fontSize: 14, color: "var(--aqua-deep)", fontWeight: 600, width: 28 }}>{n}</span>
                <div style={{ flexGrow: 1 }}>
                  <div className="serif" style={{ fontSize: 30, lineHeight: 1.05 }}>{t}</div>
                  <div style={{ fontSize: 15, lineHeight: 1.6, color: "var(--ink-2)", marginTop: 6, maxWidth: 520 }}>{d}</div>
                </div>
                <span style={{ width: 44, height: 44, borderRadius: 14, background: "#E3F5F1", color: "var(--aqua-deep)", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}><Icon name={ic} size={20} /></span>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* FAQ */}
      <section className="wrap" style={{ position: "relative", zIndex: 1, paddingTop: "clamp(50px, 7vw, 100px)", paddingBottom: "clamp(50px, 7vw, 100px)", display: "flex", flexWrap: "wrap", gap: 40 }}>
        <div style={{ flex: "1 1 300px", display: "flex", flexDirection: "column", gap: 10 }}>
          {LBL_NUM("07", "FAQ")}
          <h2 className="serif" style={{ margin: 0, fontSize: "clamp(40px, 5vw, 68px)", lineHeight: 0.96 }}>Questions, <em>answered.</em></h2>
        </div>
        <div style={{ flex: "1.4 1 460px", display: "flex", flexDirection: "column", gap: 12 }}>
          {FAQ.map(([q, a]) => (
            <details key={q} className="card" style={{ padding: 0 }}>
              <summary style={{ listStyle: "none", cursor: "pointer", padding: "20px 22px", fontSize: 17, fontWeight: 600, minHeight: 44, display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
                {q}<span className="faq-plus" aria-hidden style={{ fontSize: 22, color: "var(--aqua-deep)" }}>+</span>
              </summary>
              <div style={{ padding: "0 22px 20px", fontSize: 15, lineHeight: 1.6, color: "var(--ink-2)" }}>{a}</div>
            </details>
          ))}
        </div>
      </section>

      {/* Footer */}
      <footer style={{ position: "relative", zIndex: 1, overflow: "hidden", background: "#fff", borderTop: "1px solid var(--line)" }}>
        <div className="wrap" style={{ paddingTop: "clamp(50px, 7vw, 90px)", display: "flex", flexWrap: "wrap", justifyContent: "space-between", gap: 30 }}>
          <div style={{ flex: "1 1 320px", display: "flex", flexDirection: "column", gap: 18 }}>
            <h2 className="serif" style={{ margin: 0, fontSize: "clamp(40px, 5vw, 64px)", lineHeight: 0.96 }}>Fill your <em className="grad">vessel.</em></h2>
            <Link href="/app" className="btn btn-dark" style={{ alignSelf: "flex-start", minHeight: 56, fontSize: 17 }}>Launch app <Icon name="arrow" size={18} /></Link>
          </div>
          <div style={{ display: "flex", gap: "28px 44px", flexWrap: "wrap", fontSize: 15 }}>
            {FOOTER.map(([title, links]) => (
              <nav key={title} aria-label={title} style={{ display: "flex", flexDirection: "column", gap: 2, minWidth: 150 }}>
                <span className="label" style={{ marginBottom: 6 }}>{title}</span>
                {links.map(([label, href]) => href.startsWith("http")
                  ? <a key={href} href={href} style={FOOT_LINK}>{label}</a>
                  : <Link key={href} href={href} style={FOOT_LINK}>{label}</Link>)}
              </nav>
            ))}
          </div>
        </div>
        <div aria-hidden className="brand" style={{ fontSize: "clamp(90px, 21vw, 300px)", lineHeight: 0.8, textAlign: "center", marginTop: 40, marginBottom: "-0.12em", letterSpacing: "-0.06em", background: "linear-gradient(90deg, #0E1B2E 0%, #1FB5A6 55%, #8C82FF 100%)", WebkitBackgroundClip: "text", backgroundClip: "text", color: "transparent" }}>amphora.</div>
      </footer>
    </div>
    </>
  );
}
