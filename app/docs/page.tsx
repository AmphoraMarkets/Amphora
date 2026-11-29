import type { Metadata } from "next";
import { SITE } from "@/lib/site";
import Link from "next/link";
import { Mark, Wordmark } from "@/components/Mark";
import { Icon } from "@/components/Icon";
import { BANDS, LIQ_BUFFER, MAX_LTV, MIN_DEPTH_USD, safeLtv } from "@/lib/risk";

export const metadata: Metadata = { title: "Docs", description: "How Amphora measures risk, the open Risk API, data sources and contracts." };

const TOC = [
  ["overview", "Overview"],
  ["risk", "Risk engine"],
  ["api", "Risk API"],
  ["v1", "Public API & SDK"],
  ["borrow", "Borrow routing"],
  ["earn", "Earn"],
  ["contracts", "Contracts"],
  ["sources", "Data sources"],
  ["network", "Network"]
] as const;

function H({ id, n, children }: { id: string; n: string; children: React.ReactNode }) {
  return (
    <h2 id={id} className="serif" style={{ scrollMarginTop: 100, margin: "56px 0 14px", fontSize: "clamp(32px, 4vw, 44px)", lineHeight: 1.05, display: "flex", alignItems: "baseline", gap: 14 }}>
      <span className="num" style={{ fontSize: 14, color: "#1FB5A6" }}>{n}</span>{children}
    </h2>
  );
}
const P = ({ children }: { children: React.ReactNode }) => <p style={{ margin: "0 0 14px", fontSize: 16, lineHeight: 1.7, color: "var(--ink-2)" }}>{children}</p>;
const Code = ({ children }: { children: string }) => (
  <pre className="num" style={{ margin: "0 0 16px", padding: "16px 18px", borderRadius: 16, background: "var(--navy-deep)", color: "#DDF5EF", fontSize: 13, lineHeight: 1.6, overflowX: "auto", letterSpacing: 0 }}>{children}</pre>
);

export default function Docs() {
  const examples = [20_000, 50_000, 250_000, 1_000_000, 10_000_000, 100_000_000];
  return (
    <div style={{ position: "relative", minHeight: "100vh", overflowX: "clip" }}>
      <div className="blob" style={{ width: 380, height: 380, left: -140, top: -80, background: "#BDF3E7" }} />
      <div className="blob" style={{ width: 340, height: 340, right: -120, top: 300, background: "#DCD7FF" }} />
      <header style={{ position: "sticky", top: 12, zIndex: 20, padding: "0 12px" }}>
        <div className="glass" style={{ maxWidth: 1080, margin: "0 auto", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, minHeight: 60, padding: "0 8px 0 18px", borderRadius: 999 }}>
          <Link href="/" aria-label="Amphora home" style={{ display: "flex", alignItems: "center", gap: 8, textDecoration: "none" }}><Mark size={26} id="dc" /><Wordmark size={23} /><span className="label hide-sm" style={{ marginLeft: 8 }}>Docs</span></Link>
          <Link href="/app" className="btn btn-dark" style={{ minHeight: 46, padding: "0 20px" }}>Launch app <Icon name="arrow" size={16} /></Link>
        </div>
      </header>

      <div style={{ position: "relative", maxWidth: 1080, margin: "0 auto", padding: "40px 20px 100px", display: "flex", gap: 48, alignItems: "flex-start", flexWrap: "wrap" }}>
        <nav aria-label="On this page" className="hide-sm" style={{ flex: "0 0 200px", position: "sticky", top: 100, display: "flex", flexDirection: "column", gap: 4 }}>
          <span className="label" style={{ marginBottom: 8 }}>On this page</span>
          {TOC.map(([id, l]) => <a key={id} href={`#${id}`} style={{ color: "var(--ink-2)", textDecoration: "none", fontSize: 15, padding: "6px 0" }}>{l}</a>)}
        </nav>

        <main style={{ flex: "1 1 560px", minWidth: 0, maxWidth: 720 }}><article>
          <div className="label">Documentation</div>
          <h1 className="serif" style={{ margin: "6px 0 16px", fontSize: "clamp(48px, 7vw, 84px)", lineHeight: 0.95 }}>How Amphora <em className="grad">reads</em> the market.</h1>
          <P>Amphora is a credit and yield hub on Elysium, the Hyperliquid L2 built by Kinetiq. It compares every lender in the Hyperliquid stack, sets borrowing limits from real order-book depth, and runs yield strategies from your own wallet.</P>

          <H id="overview" n="01">Overview</H>
          <P>Three products share one risk engine:</P>
          <ul style={{ margin: "0 0 14px", paddingLeft: 20, fontSize: 16, lineHeight: 1.8, color: "var(--ink-2)" }}>
            <li><b>Borrow</b>: live rates from HyperLend, HypurrFi and Felix, ranked cheapest first, plus Hock fixed-term loans on Elysium.</li>
            <li><b>Earn</b>: delta-neutral HYPE funding, planned with live and 7-day funding data. Amphora pools follow after review.</li>
            <li><b>Markets</b>: safe loan-to-value for every market, measured from live HyperCore depth.</li>
          </ul>

          <H id="risk" n="02">Risk engine</H>
          <P>Most lenders price collateral from an oracle. That says what a token is worth, not how much of it the market can absorb during a liquidation. Amphora measures the second thing directly.</P>
          <P>For each market we read the HyperCore L2 order book and sum the USD value of bids within {BANDS.map((b) => `${b * 100}%`).join(", ")} of mid. The info API shows 20 levels per side, so we also read aggregated books and use, for every band, the finest book that reaches past it.</P>
          <Code>{`depth2 = USD of bids within 2% of mid
ltv    = 0.30 + 0.12 × log10(depth2 / 50,000)
ltv    = clamp(ltv, 0, ${MAX_LTV})        // never above ${MAX_LTV * 100}%
ltv    = 0 if depth2 < $${MIN_DEPTH_USD.toLocaleString("en-US")}   // not borrowable
liquidation threshold = ltv + ${LIQ_BUFFER}`}</Code>
          <div className="card" style={{ padding: 0, overflow: "hidden", marginBottom: 16 }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 15 }}>
              <thead><tr style={{ background: "#F4F7F6" }}><th style={{ textAlign: "left", padding: "12px 16px" }}>Depth at −2%</th><th style={{ textAlign: "right", padding: "12px 16px" }}>Safe LTV</th></tr></thead>
              <tbody>
                {examples.map((d) => (
                  <tr key={d} style={{ borderTop: "1px solid var(--line)" }}>
                    <td className="num" style={{ padding: "10px 16px" }}>${d.toLocaleString("en-US")}</td>
                    <td className="num" style={{ padding: "10px 16px", textAlign: "right", fontWeight: 600 }}>{safeLtv(d) ? `${(safeLtv(d) * 100).toFixed(1)}%` : "Not borrowable"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <P>Tiers: <b>Deep</b> from 55%, <b>Moderate</b> from 42%, <b>Thin</b> below that, <b>Too thin</b> when the market is not borrowable. Liquid-staked HYPE (kHYPE) uses the HYPE book with a 10% haircut. These parameters are v1 and will be revised after review.</P>

          <H id="api" n="03">Risk API</H>
          <P>The same data is open to any builder. No key needed. Responses are cached for about 10 seconds and allow cross-origin requests.</P>
          <Code>{`GET ${SITE}/api/risk

{
  "method": { "source": "HyperCore L2 order book (bids)", "depthBand": "-2% from mid", ... },
  "assets": [
    {
      "coin": "HYPE",
      "mid": 63.1,
      "spreadBps": 1.6,
      "depth": [{ "band": 0.005, "bidUsd": 1888113, "askUsd": 1742003 }, ...],
      "safeLtv": 0.578,
      "liqThreshold": 0.658,
      "tier": "Deep",
      "fundingApr": 0.11,
      "dayVolumeUsd": 412000000,
      "change24h": -0.005
    }
  ],
  "updatedAt": 1795933926220
}`}</Code>
          <P>Other public endpoints: <span className="num">/api/rates?collateral=HYPE&amp;borrow=USDC</span> for live lender quotes, <span className="num">/api/funding?coin=HYPE</span> for current and 7-day funding, and <span className="num">/api/book/HYPE</span> for raw books.</P>

          <P>One asset: <span className="num">GET /api/risk/HYPE</span> returns <span className="num">{"{ asset, updatedAt }"}</span>.</P>
          <P>Want it on your site without code? The <Link href="/widget" style={{ color: "var(--aqua-deep)" }}>safe-LTV widget</Link> is one line:</P>
          <Code>{`<div data-amphora-coin="HYPE" data-theme="light"></div>
<script async src="${SITE}/widget.js"></script>`}</Code>

          <P><b>On-chain on Elysium.</b> The same limits are published to the AmphoraRiskOracle contract on Elysium every 30 minutes, so other contracts can read them directly. {process.env.NEXT_PUBLIC_RISK_ORACLE ? <>Address: <span className="num">{process.env.NEXT_PUBLIC_RISK_ORACLE}</span>.</> : "Deployment is in progress; the address appears here once it is live."} Lowering a limit takes effect at once; a raise is capped at +5 points per hour, so a compromised updater cannot jump limits.</P>
          <Code>{`interface IAmphoraRiskOracle {
  // Safe LTV in basis points if updated within maxAge seconds, else 0.
  function safeLtvBps(bytes32 asset, uint256 maxAge) external view returns (uint16);
  function key(string calldata symbol) external pure returns (bytes32); // key("HYPE")
}

uint16 ltv = oracle.safeLtvBps(oracle.key("HYPE"), 1 hours);`}</Code>

          <H id="v1" n="03b">Public API v1 &amp; SDK</H>
          <P>Stable, versioned, read-only endpoints for wallets, bots and dashboards. No key, CORS open, cached for seconds. Shapes only gain fields within v1. Fair use: about 240 requests per minute per IP (60 for wallet endpoints); over that you get HTTP 429 with a Retry-After header.</P>
          <Code>{`GET /api/v1/risk                        all assets: safe LTV, liquidation threshold, depth
GET /api/v1/risk/:coin                  one asset
GET /api/v1/rates?collateral=HYPE&borrow=USDC   live quotes, cheapest open first
GET /api/v1/yields?asset=USDC           supply rates: pools and curated Morpho vaults
GET /api/v1/fixed-yield                 Pendle PT markets and fixed APY
GET /api/v1/morpho                      Morpho markets and vaults on HyperEVM
GET /api/v1/funding?coin=HYPE           Hyperliquid funding now and 7-day
GET /api/v1/wallets/:address/loans      every loan of a wallet with health factors
GET /api/v1/wallets/:address/interest   what a wallet earns and pays, per month`}</Code>
          <P>TypeScript users can use the tiny client in the repo&apos;s <span className="num">sdk/</span> folder (no dependencies):</P>
          <Code>{`import { Amphora } from "@amphora-markets/sdk";

const amphora = new Amphora();
const { quotes } = await amphora.rates("HYPE", "USDC");
const loans = await amphora.loans("0xYourWallet");
const unsafe = loans.morpho?.filter((l) => (l.healthFactor ?? 9) < 1.2);`}</Code>

          <H id="borrow" n="04">Borrow routing</H>
          <P>Choose collateral (HYPE, kHYPE, BTC, ETH) and the asset to borrow (USDC, USDT0, feUSD). Amphora ranks live offers by borrow APY and shows each lender&apos;s own maximum LTV next to Amphora&apos;s safe limit. Routed loans settle on the lender&apos;s contracts; Amphora never takes custody of collateral on these routes.</P>
          <P><b>Borrow here</b> runs the whole route from your wallet on HyperEVM: wrap HYPE if needed, approve, supply to the lender&apos;s pool, then borrow. Before the last step Amphora reads the lender&apos;s own borrowing limit for your account. Lender markets that are frozen or paused on-chain are marked <i>Closed</i> and never shown as the best route.</P>
          <P>For feUSD, Amphora opens a Felix trove for HYPE, kHYPE or BTC collateral (BTC is wrapped to Felix&apos;s feUBTC automatically): you pick your own interest rate (minimum 0.5%), the loan starts at 1,000 feUSD, and liquidation happens below 135% collateral.</P>
          <P><b>Rate alerts.</b> On the Borrow page you can ask for a push notification when the best rate drops below a level, when a lender rises above one, or when another lender is cheaper than yours. Amphora checks every 30 minutes and pings at most once per alert every 12 hours, even with the app closed.</P>
          <P>The Dashboard reads your positions on HyperLend, HypurrFi and Felix directly from the chain and shows each health factor, how far collateral can fall before liquidation, and optional browser alerts. Felix troves can be repaid, topped up, partly withdrawn, re-rated or closed from the same card. On HyperLend and HypurrFi you can repay, add collateral, withdraw, or move the loan to a cheaper lender without leaving Amphora.</P>

          <H id="earn" n="05">Earn</H>
          <P>The delta-neutral HYPE strategy holds spot HYPE and an equal 1× short perp on Hyperliquid. Price exposure cancels out, and while funding is positive, longs pay the short every hour. The planner uses the 7-day average funding on the hedged half of your size. Funding can turn negative, and both legs can be closed at any time.</P>
          <P>The HYPE hedge runs from your own Hyperliquid account. Your wallet approves a trading key that is stored only in your browser: it can place orders but never withdraw. Amphora then buys spot HYPE and shorts the same size on the perp in one request, and can close both legs the same way. If spot and perp balances are uneven, Amphora offers a spot-to-perp USDC transfer signed by your wallet.</P>
          <P><b>Leverage loop.</b> Supplies kHYPE or HYPE, borrows USDC, swaps it back into collateral through KyberSwap and supplies again, up to a target leverage capped by the depth-based safe LTV and the lender&apos;s own limit with a 10% buffer. Unwind runs the same steps in reverse. <b>Staking.</b> Stake HYPE for kHYPE with Kinetiq, or request an unstake (7-day delay). <b>Swap.</b> Any listed HyperEVM token, routed by KyberSwap with no Amphora fee.</P>

          <P><b>Elysium.</b> The Elysium tab bridges native HYPE through Elysium&apos;s canonical bridge: deposits call the Inbox on HyperEVM and arrive in minutes; withdrawals start at ArbSys on Elysium; once the rollup confirms them, Amphora builds the Outbox proof and you claim on HyperEVM in one click from the withdrawal list. Elysium tokens trade on AMMs, so Amphora estimates their 2% depth as 1% of pooled liquidity (GeckoTerminal data) and grades them with the same safe-LTV curve.</P>

          <H id="contracts" n="06">Contracts</H>
          <P><b>AmphoraMarket</b> is an isolated lending market for Amphora&apos;s own pools. It is written and tested, and <b>not deployed</b>. It will only go live after an independent security review.</P>
          <P>Security model, test results and how to report a vulnerability: <Link href="/security" style={{ color: "var(--aqua-deep)" }}>Security</Link>.</P>
          <ul style={{ margin: "0 0 14px", paddingLeft: 20, fontSize: 16, lineHeight: 1.8, color: "var(--ink-2)" }}>
            <li>LTV can be lowered by the risk keeper instantly, and raised only through a 24-hour timelock. Hard cap 70%.</li>
            <li>Withdraw, repay and liquidate keep working while paused.</li>
            <li>Liquidations: up to 50% per call, 5% bonus. Stale prices (over 1 hour) revert.</li>
          </ul>
          <a href="https://github.com/AmphoraMarkets/amphora/tree/main/contracts" className="btn btn-ghost" style={{ minHeight: 46 }}>View contracts on GitHub <Icon name="ext" size={16} /></a>

          <H id="sources" n="07">Data sources</H>
          <ul style={{ margin: "0 0 14px", paddingLeft: 20, fontSize: 16, lineHeight: 1.8, color: "var(--ink-2)" }}>
            <li>HyperCore: public Hyperliquid info API (order books, market contexts, funding history, account state).</li>
            <li>Lender rates and LTVs: DefiLlama yields API, refreshed every few minutes.</li>
            <li>Balances: Elysium and HyperEVM RPC, read from your connected wallet address.</li>
          </ul>

          <H id="network" n="08">Network</H>
          <Code>{`Network   Elysium (Kinetiq)
Chain ID  99901
RPC       https://rpc.elysium.kinetiq.xyz
Explorer  https://elysium.kinetiq.xyz/explorer
Gas       HYPE`}</Code>
        </article></main>
      </div>
    </div>
  );
}
