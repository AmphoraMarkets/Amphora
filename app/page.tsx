import { SITE } from "@/lib/site";
import Link from "next/link";
import TokenCA from "@/components/TokenCA";
import { BrandIcon } from "@/components/BrandIcon";
import { Logo } from "@/components/Logo";
import DepthVessel from "@/components/landing/DepthVessel";
import { loadRisk } from "@/lib/riskdata";
import { loadLenderData, quotesFor } from "@/lib/rates";
import { radar } from "@/lib/radar";
import { within } from "@/lib/within";
import { vaultPlan, AMPHORA_VAULT, LAUNCH_CAP_USD } from "@/lib/curator";
import { pct, usd } from "@/lib/format";

export const revalidate = 60;
// Data loaders fetch with cache: "no-store" (keepers need fresh reads); here the page-level revalidate decides instead,
// so the page is served from the CDN rather than rendered on every visit.
export const fetchCache = "force-cache";
export const dynamic = "force-static";

async function liveFacts() {
  const [risk, lenders, rad, vp] = await Promise.allSettled([loadRisk(14), loadLenderData(), within(radar(), 45_000, null), within(vaultPlan(LAUNCH_CAP_USD > 0 ? LAUNCH_CAP_USD : 1_000_000), 45_000, null)]);
  const rows = risk.status === "fulfilled" ? risk.value : [];
  const hype = rows.find((r) => r.coin === "HYPE");
  const quotes = lenders.status === "fulfilled" ? quotesFor(lenders.value, "HYPE", "USDC") : [];
  return {
    hype,
    best: quotes[0],
    quotes: quotes.slice(0, 3),
    measured: rows.length,
    atRisk: rad.status === "fulfilled" && rad.value ? rad.value.atRisk.length : null,
    vault: vp.status === "fulfilled" ? vp.value : null,
    rows: rows.slice(0, 5),
    vessel: rows.filter((r) => r.safeLtv > 0).slice(0, 5)
  };
}

const FAQ = [
  ["Does Amphora hold my funds?", "No. Loans and deposits settle directly on the lender you choose. Amphora's contracts only pass funds through inside a single transaction and hold nothing between them."],
  ["What can the keeper do with my loan?", "Only what you switched on, at your trigger and within your price limit, checked by the contract itself. It cannot withdraw your funds, and you can turn every automation off on Your automations."],
  ["How is the safe LTV calculated?", "From live HyperCore order-book depth: the bids within 2% of the price are mapped onto a loan-to-value curve, capped at 70%. Markets with too little depth get no limit."],
  ["Which lenders are covered?", "HyperLend, HypurrFi, Felix and Morpho on HyperEVM, compared live. Earn adds Kinetiq staking, Pendle fixed yield and curated vaults."],
  ["What is the Amphora vault?", "A Morpho USDC vault owned by the Amphora Safe. A keeper applies published rules: only well-graded markets, caps sized to order-book depth, a small launch limit, and fast exits when a grade drops. 10% of interest goes to the Safe; nothing on deposits or withdrawals."],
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




export default async function Landing() {
  const f = await liveFacts();
  const hypeD2 = f.hype?.depth.find((d) => d.band === 0.02)?.bidUsd;
  const ecosystem = ["Hyperliquid", "Elysium", "HyperLend", "HypurrFi", "Morpho", "Felix", "Euler", "Kinetiq", "Pendle"];
  const tierPill = (t: string) => (t === "Deep" ? "pill-deep" : t === "Moderate" ? "pill-mod" : t === "Thin" ? "pill-thin" : "pill-none");

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(JSONLD) }} />
      <div className="lp">
        {/* Hero: the promise on the left, the live vessel on the right. The vessel is the one bold thing on the page. */}
        <section className="lp-hero">
          <div className="lp-wrap lp-hero-grid">
            <div className="lp-hero-copy">
              <Link href="/status" className="lp-live"><span className="lp-live-logos"><Logo name="Hyperliquid" size={22} /><Logo name="Elysium" size={22} /></span>Live on HyperEVM and Elysium</Link>
              <h1 className="lp-display">Borrow anywhere. Stay clear of liquidation.</h1>
              <p className="lp-lead">Amphora finds the cheapest loan across every lender on Hyperliquid&apos;s HyperEVM, sizes it to what the order book can really absorb, and steps in before a liquidation can. All from your own wallet.</p>
              <div className="lp-ctas">
                <Link prefetch={false} href="/app/borrow" className="btn btn-aqua lp-btn">Find a loan</Link>
                <Link prefetch={false} href="/app/automations" className="btn lp-btn lp-btn-ghost">Protect a loan</Link>
              </div>
              <p className="lp-now">
                {f.best ? <>Right now the cheapest USDC loan against HYPE is <b className="num">{pct(f.best.borrowApy / 100)}</b> on {f.best.lender.name}{hypeD2 ? <>, with <b className="num">{usd(hypeD2, true)}</b> of HYPE bids within 2% of the price</> : null}.</> : "Comparing lenders live."}
              </p>
              <div style={{ marginTop: 18 }}><TokenCA /></div>
            </div>
            <div className="lp-hero-art"><DepthVessel rows={f.vessel} /></div>
          </div>
          <div className="lp-wrap lp-with" aria-label="Works with">
            <span className="lp-with-lead">Works with</span>
            {ecosystem.map((n) => <span key={n} className="lp-with-item"><Logo name={n} size={20} />{n}</span>)}
          </div>
        </section>

        {/* What you can do: three rows, each with a live piece of the app beside it. */}
        <section id="products" className="lp-wrap lp-section">
          <h2 className="lp-h2">Three things, done properly.</h2>

          <div className="lp-row">
            <div className="lp-row-copy">
              <h3 className="lp-h3">The cheapest loan that can actually fill</h3>
              <p>Every lender is quoted for your exact loan, and you are routed to the cheapest one that can actually fill it. Big loans can be split across lenders.</p>
              <Link prefetch={false} href="/app/borrow" className="lp-link">Compare rates</Link>
            </div>
            <div className="lp-panel">
              <div className="lp-panel-head"><span>USDC against HYPE</span><span className="lp-muted">borrow APY, live</span></div>
              {f.quotes.map((q, i) => (
                <div key={q.lender.id} className="lp-quote" data-best={i === 0 || undefined}>
                  <Logo name={q.lender.name} size={26} /><span className="lp-grow">{q.lender.name}</span>
                  {i === 0 && <span className="pill pill-deep">Cheapest</span>}
                  <span className="num lp-rate">{pct(q.borrowApy / 100)}</span>
                </div>
              ))}
              {f.quotes.length === 0 && <div className="lp-muted" style={{ padding: 12 }}>Comparing lenders…</div>}
            </div>
          </div>

          <div className="lp-row lp-row-flip">
            <div className="lp-row-copy">
              <h3 className="lp-h3">A keeper that steps in before liquidation</h3>
              <p>Set a trigger and a target. If health falls to the trigger, Amphora sells just enough collateral to bring it back. Stop-loss, take-profit and auto-refinance work the same way, inside limits the contract enforces.</p>
              <Link prefetch={false} href="/app/automations" className="lp-link">See automations</Link>
            </div>
            <div className="lp-panel">
              <div className="lp-panel-head"><span>Auto-protect</span><span className="lp-muted">health factor</span></div>
              <div className="lp-health" aria-label="Health falls to the trigger at 1.15, auto-protect brings it back to the target at 1.40">
                <div className="lp-health-track"><span className="lp-health-fill" /></div>
                <div className="lp-health-marks">
                  <span style={{ left: "8%" }}>1.00<br /><small>liquidation</small></span>
                  <span style={{ left: "30%" }} data-tone="warn">1.15<br /><small>trigger</small></span>
                  <span style={{ left: "62%" }} data-tone="ok">1.40<br /><small>target</small></span>
                </div>
              </div>
              <div className="lp-tags">{["Stop-loss", "Take-profit", "Auto-refinance", "Soft liquidation", "One-click hedge"].map((t) => <span key={t}>{t}</span>)}</div>
            </div>
          </div>

          <div className="lp-row">
            <div className="lp-row-copy">
              <h3 className="lp-h3">A USDC vault that follows written rules</h3>
              <p>The Amphora vault lends USDC on Morpho only to well-graded markets, caps each one by real order-book depth, and pulls out as soon as a grade drops. Rules and positions are public; the vault is owned by the Amphora Safe and takes 10% of interest.</p>
              <Link prefetch={false} href={AMPHORA_VAULT ? "/app/earn?tab=pools&asset=USDC" : "/vault"} className="lp-link">{AMPHORA_VAULT ? "Lend to the vault" : "Read the rules"}</Link>
              <p className="lp-muted" style={{ fontSize: 14 }}>Plus staking, fixed yield, swaps and live risk data in the app. <Link prefetch={false} href="/app/earn" className="lp-link">Explore Earn</Link></p>
            </div>
            <div className="lp-panel">
              <div className="lp-panel-head"><span>Amphora USDC vault</span><span className="lp-muted">{LAUNCH_CAP_USD > 0 ? `caps at launch, ${usd(LAUNCH_CAP_USD, true)} total` : "market caps"}</span></div>
              {(f.vault?.rows ?? []).slice(0, 5).map((r) => (
                <div key={r.market.id} className="lp-quote"><Logo name={r.market.collateral.symbol} size={26} /><span className="lp-grow">{r.market.collateral.symbol} · {Math.round(r.market.lltv * 1000) / 10}%</span>{r.grade === "New" ? <span className="pill pill-deep">Amphora market</span> : <span className="pill pill-mod">Grade {r.grade}</span>}<span className="num lp-rate">{usd(r.capUsd, true)}</span></div>
              ))}
              {!f.vault?.rows.length && <div className="lp-muted" style={{ padding: 12 }}>Reading the vault&apos;s rules…</div>}
            </div>
          </div>
        </section>

        {/* Why depth: a real sequence, so it is numbered. */}
        <section id="risk" className="lp-band">
          <div className="lp-wrap lp-why">
            <div>
              <h2 className="lp-h2">Limits from real depth, not just a price.</h2>
              <p className="lp-body">Lending breaks when liquidity is thin: the oracle says the price is fine, but nobody is there to buy the collateral. Amphora reads how much the HyperCore order book can absorb and sets every limit from it.</p>
              <ol className="lp-steps">
                <li><b>Measure</b> the bids within 2% of the price, every few minutes.</li>
                <li><b>Score</b> each market as deep, moderate, thin or too thin.</li>
                <li><b>Limit</b> the safe LTV to what that depth supports, never above 70%.</li>
              </ol>
              <div className="lp-ctas">
                <Link prefetch={false} href="/app/markets" className="btn btn-aqua lp-btn">Explore markets</Link>
                <Link href="/docs/risk-engine" className="btn lp-btn lp-btn-ghost">How limits are set</Link>
              </div>
            </div>
            <div className="lp-panel">
              <div className="lp-panel-head"><span>Safe LTV by market</span><span className="lp-muted">bids within 2%, live</span></div>
              {f.rows.map((r) => {
                const d2 = r.depth.find((d) => d.band === 0.02)?.bidUsd ?? 0;
                return (
                  <Link prefetch={false} key={r.coin} href={`/app/markets/${r.coin}`} className="lp-mkt">
                    <Logo name={r.coin} size={24} />
                    <span className="lp-mkt-name"><b>{r.coin}</b><small>{usd(d2, true)}</small></span>
                    <span className="lp-mkt-bar"><span style={{ width: `${(r.safeLtv / 0.7) * 100}%`, background: r.tier === "Thin" ? "var(--warn)" : r.tier === "Too thin" ? "var(--risk)" : "var(--aqua)" }} /></span>
                    <span className="num lp-rate">{r.safeLtv ? pct(r.safeLtv, 0) : "—"}</span>
                    <span className={`pill ${tierPill(r.tier)} hide-sm`}>{r.tier}</span>
                  </Link>
                );
              })}
              {f.rows.length === 0 && <div className="lp-muted" style={{ padding: 12 }}>Live data is loading. Refresh in a moment.</div>}
            </div>
          </div>
        </section>

        {/* Safety: plain statements, no cards. */}
        <section id="security" className="lp-wrap lp-section">
          <div className="lp-split-head">
            <h2 className="lp-h2">Built to be boring where it matters.</h2>
            <Link href="/security" className="lp-link">Security details</Link>
          </div>
          <div className="lp-facts">
            {[
              ["security", "Your funds stay with the lender", "Loans and deposits settle on HyperLend, HypurrFi, Felix or Morpho. Amphora's contracts hold nothing between transactions."],
              ["automations", "Your rules, enforced on-chain", "Keepers can only act at your trigger and inside your price limit, checked by the contract."],
              ["permissions", "Revoke in one place", "Every permission you gave is listed live, with one button to take it back."],
              ["sdk", "Open and tested", "Public code, 240 tests, fuzzing and static analysis. Owned by a multisig."]
            ].map(([ic, t, d]) => (
              <div key={t} className="lp-fact">
                <span aria-hidden className="lp-fact-icon"><BrandIcon name={ic} size={22} /></span>
                <div><h3>{t}</h3><p>{d}</p></div>
              </div>
            ))}
          </div>
        </section>

        {/* FAQ */}
        <section className="lp-wrap lp-section lp-faq">
          <div>
            <h2 className="lp-h2">Questions</h2>
            <Link href="/help" className="lp-link">Help center</Link>
          </div>
          <div>
            {FAQ.slice(0, 3).map(([q, a]) => (
              <details key={q} className="lp-q">
                <summary>{q}<span className="faq-plus" aria-hidden>+</span></summary>
                <p>{a}</p>
              </details>
            ))}
          </div>
        </section>
      </div>
    </>
  );
}
