import { BANDS, LIQ_BUFFER, MAX_LTV, MIN_DEPTH_USD, safeLtv } from "@/lib/risk";
import { SITE } from "@/lib/site";
import { A, C, Callout, Cards, Code, H2, P, Steps, Table, UL } from "./ui";

export type DocPage = { slug: string; group: string; title: string; description: string; keywords?: string; body: () => React.ReactNode };


export const GROUPS = ["Get started", "Borrow", "Earn", "Risk", "Teams", "Builders", "Reference"] as const;

export const DOCS: DocPage[] = [
  // ---------------------------------------------------------------- Get started
  {
    slug: "", group: "Get started", title: "Introduction", description: "What Amphora is, and how it reads the market from order-book depth.",
    body: () => (<>
      <P>Amphora is a credit and yield hub for the Hyperliquid stack (HyperEVM and Elysium). It compares every lender, sets borrowing limits from real order-book depth instead of oracle prices alone, and gives you the tools to protect, move, automate and close a loan without leaving one app. You always sign from your own wallet; Amphora never holds your collateral.</P>
      <Cards items={[
        ["Quickstart", "Connect, borrow at the best rate, protect the loan: 5 minutes.", "/docs/quickstart"],
        ["Borrowing", "Routing, Felix troves, split borrows, rate orders, backtests.", "/docs/borrowing"],
        ["Loan tools", "Protect, move, automate or close any loan.", "/docs/loan-tools"],
        ["Earning", "Pools, vaults, auto-yield, Felix Stability Pools, fixed yield.", "/docs/earning"],
        ["Risk engine", "How safe LTV is measured from order-book depth.", "/docs/risk-engine"],
        ["API & SDK", "Public REST v1, live stream, webhooks, SDK.", "/docs/api"]
      ]} />
      <H2>The idea in one paragraph</H2>
      <P>An oracle tells you what a token is worth. It does not tell you how much of it the market can absorb when a lender has to liquidate. Amphora measures that second thing from the HyperCore order book and turns it into a safe loan-to-value for every asset. The same number grades lenders, caps Amphora&apos;s vaults and warns you before your own loan gets close to the edge.</P>
      <H2>What you can do</H2>
      <UL>
        <li><b>Borrow</b> against HYPE, kHYPE, BTC or ETH at the cheapest live rate on HyperLend, HypurrFi, Morpho, Felix or Euler, or split a big borrow across them.</li>
        <li><b>Earn</b> from pools and curated Morpho vaults, Felix Stability Pools, Pendle fixed yield or the delta-neutral HYPE funding trade.</li>
        <li><b>Protect</b> loans with auto-protect, stop-loss and take-profit, soft liquidation, or a one-click HYPE hedge.</li>
        <li><b>Move</b> a loan to a cheaper lender, another collateral or debt token, into Felix, or to another wallet, in one transaction.</li>
        <li><b>Automate</b>: auto-refinance, auto-yield, auto-repay from yield, borrow limit orders.</li>
        <li><b>Build</b>: open API, live WebSocket stream, webhooks, SDK, embeddable widgets, curator tools.</li>
      </UL>
    </>)
  },
  {
    slug: "quickstart", group: "Get started", title: "Quickstart", description: "Connect, borrow at the best rate and protect the loan.",
    body: () => (<>
      <Steps items={[
        ["Connect a wallet", <>Open <A href="/app">the app</A> and connect. Browser wallets are found automatically; WalletConnect covers mobile wallets. Inside a Safe, Amphora connects the Safe by itself (see <A href="/docs/safe-app">Safe App</A>).</>],
        ["Get HYPE onto HyperEVM", <>Gas is paid in HYPE. If your HYPE sits on Hyperliquid (HyperCore), move it to HyperEVM from Hyperliquid&apos;s app; the Dashboard shows your balance on each network.</>],
        ["Pick collateral and what to borrow", <>On <A href="/app/borrow">Borrow</A> choose HYPE, kHYPE, BTC or ETH and USDC, USD₮0 or feUSD. Offers are ranked cheapest first; each shows how your size moves its rate.</>],
        ["Borrow from your wallet", <>Press <b>Borrow here</b>. Amphora wraps HYPE if needed, approves, supplies and borrows in as few signatures as your wallet allows (one with wallets that batch).</>],
        ["Protect the loan", <>On the Dashboard open the loan&apos;s <b>Protect, move, automate or close</b> menu and turn on alerts, auto-protect or a stop. See <A href="/docs/loan-tools">Loan tools</A>.</>]
      ]} />
      <Callout tone="tip">Try everything without a wallet first: <A href="/app?demo=1">demo mode</A> shows a sample portfolio with live prices.</Callout>
    </>)
  },
  {
    slug: "concepts", group: "Get started", title: "Key concepts", description: "LTV, health factor, LLTV, safe LTV, keepers, grades.", keywords: "glossary health factor ltv lltv liquidation keeper grade",
    body: () => (<>
      <Table head={["Term", "Meaning"]} rows={[
        ["LTV", "Loan-to-value: debt divided by collateral value."],
        ["Max LTV", "The most a lender lets you borrow against an asset."],
        ["Liquidation threshold / LLTV", "The LTV at which a lender may liquidate you. On Morpho it is the market's LLTV; on Aave-style pools a per-asset threshold above the max LTV."],
        ["Health factor", "Collateral value × liquidation threshold ÷ debt. Below 1, the loan can be liquidated."],
        ["Felix collateral ratio", "Collateral value ÷ debt for a Felix trove. Liquidation below the branch's minimum (110–135%)."],
        ["Safe LTV", "Amphora's own limit for an asset, from order-book depth (see Risk engine)."],
        ["Grade", "A–D safety grade of a lender, market or vault: oracle quality, liquidation depth, concentration, track record."],
        ["Keeper", "Amphora's bot that runs automations you switched on. It can only act inside the rules you set on-chain."],
        ["Flash loan", "A loan repaid in the same transaction. Morpho's is free; Amphora uses it to move or close loans in one step."]
      ]} />
    </>)
  },
  // ---------------------------------------------------------------- Borrow
  {
    slug: "borrowing", group: "Borrow", title: "Borrowing", description: "Routing, Felix troves, split borrows, rate orders and backtests.", keywords: "borrow route rate felix feusd split rate order backtest liquidation odds chance share plan compare lenders",
    body: () => (<>
      <H2>Best-rate routing</H2>
      <P>Choose collateral (HYPE, kHYPE, BTC, ETH) and the asset to borrow (USDC, USD₮0, feUSD). Amphora ranks live offers by borrow APY and shows each lender&apos;s maximum LTV next to Amphora&apos;s safe limit, the liquidity left, and how your borrow would push the lender&apos;s variable rate up. Markets frozen or paused on-chain show as <i>Closed</i>.</P>
      <P><b>Borrow here</b> runs the whole route from your wallet: wrap HYPE if needed, approve, supply, borrow. Before the last step Amphora re-reads the lender&apos;s own limit for your account.</P>
      <H2>Felix troves (feUSD)</H2>
      <P>For feUSD, Amphora opens a Felix trove for HYPE, kHYPE or BTC (BTC is wrapped to Felix&apos;s feUBTC automatically). You pick your own interest rate (minimum 0.5%); troves start at 1,000 feUSD. Felix redeems the lowest-rate troves first, so the trove card shows how much debt sits in front of yours, and <b>auto-rate</b> can keep your rate just safe enough.</P>
      <H2>Split borrow</H2>
      <P>A large borrow pushes one lender&apos;s rate up. For sizes from about $20K, Amphora works out the cheapest split across HyperLend, HypurrFi and Morpho markets from each lender&apos;s own rate curve, and opens one loan per lender at the same LTV. Example from 30 Nov 2026: 1.5M USDC against HYPE cost 6.73% blended versus 10.19% on one lender.</P>
      <H2>Rate orders</H2>
      <P>Rate too high today? Place a <b>borrow limit order</b>: &ldquo;borrow X against Y on this lender once its rate is at or under R%&rdquo;. The collateral stays in your wallet until the keeper fills the order; the contract checks the rate after the borrow and a safety margin. Orders expire and can be cancelled.</P>
      <H2>Backtest a loan</H2>
      <P><b>Backtest this loan</b> replays the last 30, 60 or 90 days of the collateral&apos;s real price (Hyperliquid candles, using each period&apos;s low) with interest at each lender&apos;s recorded rate, and shows the lowest health, when it happened, interest paid and whether the loan would have been liquidated.</P>
      <H2>Liquidation odds</H2>
      <P>Next to the liquidation price, Borrow shows the chance that the collateral touches it within 7 and 30 days. It treats the price as a random walk with the collateral&apos;s volatility over the last 60 daily candles on Hyperliquid (<A href="/api/vol">/api/vol</A>) and uses the reflection principle: P = 2·Φ(ln(liq / price) / (σ·√t)). Real markets jump and have fat tails, so read the number as a floor. When the 30-day chance is above 10%, <b>Borrow here</b> asks once more and offers the highest LTV that keeps it under 5%.</P>
      <H2>Share a plan</H2>
      <P><b>Share this plan</b> opens a page with a live card of the loan you set up (collateral, amount, LTV against the safe limit, best lender and liquidation price) to post or download. <b>Open this plan</b> on that page brings the same inputs back into Borrow.</P>
      <H2>Compare lenders</H2>
      <P><A href="/compare">/compare</A> puts HyperLend, HypurrFi, Felix, Morpho and Euler side by side: the cheapest open stablecoin loan per collateral, max LTV, the biggest pool, safety grade and bad debt, with a page for every pair.</P>
      <H2>Public Allocator</H2>
      <P>When a Morpho market is short of liquidity, the borrow first asks Morpho&apos;s Public Allocator to move liquidity in from vaults that allow it (within their curators&apos; limits), in the same batch.</P>
    </>)
  },
  {
    slug: "loan-tools", group: "Borrow", title: "Loan tools", description: "Protect, move, automate or close a loan.", keywords: "auto-protect stop loss take profit soft liquidation hedge collateral swap debt swap migrate transfer close emergency",
    body: () => (<>
      <P>Every loan on the Dashboard has one menu, <b>Protect, move, automate or close</b>, grouped by what you want to do.</P>
      <H2>Protect</H2>
      <Table head={["Tool", "What it does", "Where"]} rows={[
        ["Alerts", "Push notification when health drops, even with the app closed.", "All lenders"],
        ["Auto-protect", "When health falls to your trigger, sell just enough collateral to repay back to your target.", "Morpho, HyperLend, HypurrFi, Felix"],
        ["Stop-loss / take-profit", "At your price, close the whole loan with its collateral and return the rest.", "Morpho, HyperLend, HypurrFi, Felix"],
        ["Soft liquidation", "Morpho pre-liquidation: small partial liquidations before the hard line, with a smaller bonus.", "Morpho"],
        ["Hedge", "Short HYPE on Hyperliquid sized to your HYPE collateral, from the Dashboard.", "Any HYPE-backed loan"]
      ]} />
      <Callout tone="warn">Guards are checked every 5 minutes. A very fast crash can still beat them, so keep alerts on. Felix closes need to buy feUSD, which trades thin: the guard shows today&apos;s cost.</Callout>
      <H2>Move</H2>
      <UL>
        <li><b>Swap collateral</b>: same debt, different collateral, one transaction.</li>
        <li><b>Swap debt</b>: same collateral, owe USD₮0 instead of USDC (or back).</li>
        <li><b>Move to Morpho</b> from HyperLend / HypurrFi, or <b>into Felix</b> at a rate you pick.</li>
        <li><b>Move to another wallet</b> (a Safe, a hardware wallet): the receiving wallet accepts first at <C>/app/receive</C>.</li>
      </UL>
      <H2>Automate</H2>
      <P>Auto-refinance moves the loan to whichever lender is cheaper by your margin (see <A href="/docs/automation">Automation</A>).</P>
      <H2>Close</H2>
      <P><b>Repay with collateral</b> sells part of the collateral to pay down debt; <b>Close in one go</b> repays everything with a flash loan and returns the rest. The Dashboard&apos;s <b>Emergency: close all my loans</b> does this for every loan at once, with a preview of what comes back.</P>
    </>)
  },
  {
    slug: "automation", group: "Borrow", title: "Automation", description: "Auto-refinance, auto-yield, auto-repay, keepers and permissions.", keywords: "auto refinance auto yield auto repay keeper permissions revoke",
    body: () => (<>
      <P>Automations run on Amphora&apos;s keeper every 5 or 30 minutes. Each one is a contract rule you switch on from your wallet; the keeper decides <i>when</i>, never <i>where</i> or <i>how much</i> beyond your rule.</P>
      <Table head={["Automation", "Rule enforced on-chain", "Checked"]} rows={[
        ["Auto-refinance (Morpho)", "Only into markets you approved, only when cheaper by your margin.", "30 min"],
        ["Auto-refinance across lenders", "HyperLend ↔ HypurrFi ↔ Morpho, same tokens, new rate after the move lower by your margin, safety margin kept, once a day max.", "30 min"],
        ["Auto-protect, stops", "Your trigger, your target, your slippage vs the lender's oracle.", "5 min"],
        ["Felix auto-rate", "Your rate band, only when redemption risk calls for it.", "30 min"],
        ["Auto-yield", "Only between vaults you ticked, same asset, ≤ 0.2% loss, once a day max.", "30 min"],
        ["Auto-repay from yield", "Only value above your baseline, on your schedule, to your own loan.", "30 min"],
        ["Rate orders", "Exactly your amounts, only at or under your rate cap, safety margin kept.", "30 min"]
      ]} />
      <H2>What you grant, and how to take it back</H2>
      <UL>
        <li><b>Morpho authorization</b> for the helper contract: revoke from the feature (Turn off) or on Morpho.</li>
        <li><b>aToken approval</b> (HyperLend / HypurrFi collateral): revoke with an approval of 0.</li>
        <li><b>Credit delegation</b> (borrowing in your name on HyperLend / HypurrFi): capped at your debt plus 10%.</li>
        <li><b>Felix managers</b>: turning a Felix guard off hands both roles back to you.</li>
      </UL>
      <P>Every automation you switched on, with its limits and an off switch, is on <A href="/app/automations">Your automations</A>.</P>
      <P>All of these are listed live on <A href="/app/permissions">Permissions</A>, where you can revoke one or all of them in one go.</P>
      <H2>Watching the keepers</H2>
      <UL>
        <li><b>Status page</b>: every keeper&apos;s last run (checked, acted, failed) and the keeper gas balance live on <A href="/status">/status</A>. Subscribers get a push when gas runs low or a keeper stops.</li>
        <li><b>Your log</b>: the Dashboard shows &quot;Done for you by Amphora&quot;, each automated action on your wallet with its transaction. Also at <C>/api/keeper-log?user=0x…</C>.</li>
      </UL>
    </>)
  },
  // ---------------------------------------------------------------- Earn
  {
    slug: "earning", group: "Earn", title: "Earning", description: "Pools, vaults, auto-yield, Felix Stability Pools, fixed yield and the HYPE funding trade.", keywords: "earn lend vault auto yield stability pool pendle fixed delta neutral hedge leverage loop stake",
    body: () => (<>
      <H2>Lend at the best open rate</H2>
      <P><A href="/app/earn">Earn → Pools</A> lists every supply rate over $500K for USDC, USD₮0, HYPE, kHYPE, BTC and ETH: lending pools and Morpho vaults with their grade, liquidity you could withdraw now, and history.</P>
      <H2>Auto-yield and auto-repay</H2>
      <P>Your vault deposits can move by themselves to the best paying vault you ticked (at most once a day), and what a deposit earns can pay down a loan in the same token while the principal stays.</P>
      <H2>Interest to HYPE</H2>
      <P>Keep USDC or USD₮0 in a listed Morpho vault and, on your schedule, only the interest it earned is swapped to HYPE and sent to your wallet. The deposit stays in the vault (with that vault&apos;s lending risk). The contract takes only value above what you held when you started, sells it for no less than the HyperCore oracle price minus 1.5%, and caps the total enrolled during launch. Not yet audited by a third party.</P>
      <H2>Covered calls on HYPE</H2>
      <P>Sell a call on HYPE you hold and get the premium upfront, through <A href="https://app.rysk.finance">Rysk</A> on HyperEVM: fully collateralised, settled automatically at Friday 08:00 UTC expiries. If HYPE ends above the strike it is sold at the strike; otherwise it comes back to you. For now Amphora links to Rysk; in-app trading follows once Rysk opens integrator access.</P>
      <H2>Felix Stability Pools</H2>
      <P>Deposit feUSD into a Felix branch&apos;s Stability Pool and earn 75% of that branch&apos;s borrow interest plus liquidation gains in the branch&apos;s collateral.</P>
      <H2>Fixed yield</H2>
      <P>Pendle principal tokens (PT) lock a fixed APY until maturity: the discount you buy at is your yield.</P>
      <H2>Delta-neutral HYPE funding</H2>
      <P>Spot HYPE plus an equal short perp on Hyperliquid: price moves cancel, and while funding is positive, longs pay the short every hour. It runs from your own Hyperliquid account with a browser-only trading key that can place orders but never withdraw.</P>
      <H2>Leverage loop and staking</H2>
      <P>The leverage loop supplies kHYPE or HYPE, borrows USDC, swaps it back into collateral and repeats up to a target capped by the safe LTV. Stake HYPE for kHYPE with Kinetiq or request an unstake (7-day delay).</P>
    </>)
  },
  // ---------------------------------------------------------------- Risk
  {
    slug: "risk-engine", group: "Risk", title: "Risk engine", description: "Safe LTV from HyperCore order-book depth.", keywords: "safe ltv depth order book formula liquidation threshold tier",
    body: () => {
      const examples = [20_000, 50_000, 250_000, 1_000_000, 10_000_000, 100_000_000];
      return (<>
        <P>For each market Amphora reads the HyperCore L2 order book and sums the USD value of bids within {BANDS.map((b) => `${b * 100}%`).join(", ")} of mid, using aggregated books where 20 levels do not reach far enough.</P>
        <Code title="Safe LTV">{`depth2 = USD of bids within 2% of mid
ltv    = 0.30 + 0.12 × log10(depth2 / 50,000)
ltv    = clamp(ltv, 0, ${MAX_LTV})        // never above ${MAX_LTV * 100}%
ltv    = 0 if depth2 < $${MIN_DEPTH_USD.toLocaleString("en-US")}   // not borrowable
liquidation threshold = ltv + ${LIQ_BUFFER}`}</Code>
        <Table head={["Depth at −2%", "Safe LTV"]} rows={examples.map((d) => [`$${d.toLocaleString("en-US")}`, safeLtv(d) ? `${(safeLtv(d) * 100).toFixed(1)}%` : "Not borrowable"])} />
        <P>Tiers: <b>Deep</b> from 55%, <b>Moderate</b> from 42%, <b>Thin</b> below that. Liquid-staked HYPE (kHYPE) uses the HYPE book with a 10% haircut. Elysium tokens trade on AMMs, so their 2% depth is estimated as 1% of pooled liquidity.</P>
        <H2>On-chain: AmphoraRiskOracle</H2>
        <Code title="Solidity">{`interface IAmphoraRiskOracle {
  // Safe LTV in basis points if updated within maxAge seconds, else 0.
  function safeLtvBps(bytes32 asset, uint256 maxAge) external view returns (uint16);
  function key(string calldata symbol) external pure returns (bytes32); // key("HYPE")
}`}</Code>
        <P>Values are posted when a safe LTV moves by at least one percentage point or a tier changes, and at least every three hours otherwise. Read with a <code>maxAge</code> of four hours or more.</P>
      </>);
    }
  },
  {
    slug: "safety", group: "Risk", title: "Grades and safety", description: "Grades, incidents, bad debt, radar, stress tests.", keywords: "grade incidents bad debt radar stress cascade liquidation map oracle",
    body: () => (<>
      <P>Amphora grades every lender, Morpho market and vault from A to D on oracle quality, liquidation depth versus its thresholds, concentration and track record. See <A href="/grades">Grades</A>.</P>
      <UL>
        <li><A href="/radar">Radar</A>: loans close to liquidation and recent liquidations.</li>
        <li><A href="/liquidation-map">Liquidation map</A> and cascade: where liquidations would stack up if prices fall.</li>
        <li><A href="/bad-debt">Bad debt</A>, <A href="/incidents">Incidents</A>, <A href="/oracles">Oracles</A>, <A href="/pending">Pending vault changes</A>.</li>
        <li>Stress tests on your Dashboard and on every vault page; backtests on Borrow.</li>
      </UL>
    </>)
  },
  // ---------------------------------------------------------------- Teams
  {
    slug: "safe-app", group: "Teams", title: "Safe App", description: "Use Amphora from a Safe multisig.", keywords: "safe multisig dao treasury",
    body: () => (<>
      <Steps items={[
        ["Open your Safe on HyperEVM", "In Safe{Wallet} (app.safe.global) or Den."],
        ["Add a custom app", <>Apps → My custom apps → Add custom Safe App, paste <C>{`${SITE}/app`}</C>.</>],
        ["Use it like the normal app", "Amphora connects the Safe by itself; multi-step actions become one Safe transaction."],
        ["Sign and execute", "Co-signers confirm in Safe; Amphora waits until it executes."]
      ]} />
      <P>Only Safe{"{"}Wallet{"}"} and Den may frame the app. More: <A href="/safe">Amphora for Safe</A>, and <A href="/treasury">Treasury mode</A> for reporting.</P>
    </>)
  },
  {
    slug: "curator-tools", group: "Teams", title: "Curator tools", description: "Create a Morpho market or your own vault.", keywords: "curator vault metamorpho create market lltv oracle",
    body: () => (<>
      <P><A href="/app/curate">Curator tools</A> let anyone create a Morpho market (pair, oracle, enabled LLTV; the oracle price is checked and the LLTV compared with Amphora&apos;s depth line) or a MetaMorpho vault set up with Amphora&apos;s rules: only A/B-graded markets, caps from order-book depth, supply queue by rate, a fee, then a timelock.</P>
      <Callout tone="warn">Markets are permanent: nobody can change their oracle or LLTV. A wrong oracle is the most common way new markets lose money.</Callout>
    </>)
  },
  // ---------------------------------------------------------------- Builders
  {
    slug: "api", group: "Builders", title: "API", description: "Public REST API v1: risk, rates, yields, wallets.", keywords: "api rest endpoints v1 rate limit key cors",
    body: () => (<>
      <P>Stable, versioned, read-only endpoints. No key needed, CORS open, cached for seconds. Shapes only gain fields within v1. Fair use: about 240 requests a minute per IP (60 for wallet endpoints); an <A href="/developers">API key</A> raises that 5×. Over the limit you get HTTP 429 with Retry-After.</P>
      <Code title="Endpoints">{`GET /api/v1/risk                        all assets: safe LTV, liquidation threshold, depth
GET /api/v1/risk/:coin                  one asset
GET /api/v1/rates?collateral=HYPE&borrow=USDC   live quotes, cheapest open first
GET /api/v1/yields?asset=USDC           supply rates: pools and curated Morpho vaults
GET /api/v1/fixed-yield                 Pendle PT markets and fixed APY
GET /api/v1/morpho                      Morpho markets and vaults on HyperEVM
GET /api/v1/funding?coin=HYPE           Hyperliquid funding now and 7-day
GET /api/v1/wallets/:address/loans      every loan of a wallet with health factors
GET /api/v1/wallets/:address/interest   what a wallet earns and pays, per month
GET /api/rates/split?collateral=HYPE&borrow=USDC&amount=500000&ltv=0.4   cheapest split
GET /api/backtest?collateral=HYPE&borrow=USDC&amount=100&ltv=0.5&days=90  loan backtest`}</Code>
      <Code title={`curl ${SITE}/api/v1/risk/HYPE`}>{`{ "coin": "HYPE", "mid": 63.1, "safeLtv": 0.578, "liqThreshold": 0.658, "tier": "Deep", ... }`}</Code>
    </>)
  },
  {
    slug: "sdk", group: "Builders", title: "SDK", description: "TypeScript client for the API and the live stream.", keywords: "sdk typescript npm client stream",
    body: () => (<>
      <P>Install it straight from amphora.markets: no npm account, no key, no dependencies. Works with npm, pnpm and yarn.</P>
      <Code title="Install">{`npm i ${SITE}/sdk/amphora-sdk-latest.tgz
# or pin a version
npm i ${SITE}/sdk/amphora-sdk-0.2.1.tgz`}</Code>
      <Code title="Use">{`import { Amphora, stream } from "@amphora-markets/sdk";

const amphora = new Amphora();
const { quotes } = await amphora.rates("HYPE", "USDC");
const loans = await amphora.loans("0xYourWallet");

const s = stream(["rates:HYPE/USDC", "wallet:0xYourWallet"], (m) => {
  if (m.type === "update") console.log(m.topic, m.data);
}); // reconnects by itself`}</Code>
    </>)
  },
  {
    slug: "stream", group: "Builders", title: "Live stream", description: "WebSocket feed of rates, wallet health, radar and status.", keywords: "websocket stream realtime",
    body: () => (<>
      <P>Connect to <C>wss://…/api/v1/stream</C>, send <C>{`{"subscribe":["rates:HYPE/USDC","wallet:0x…","radar","status"]}`}</C>. Each topic sends a snapshot and an update only when its data changes. Full reference: <A href="/stream">Live stream</A>.</P>
    </>)
  },
  {
    slug: "integrations", group: "Builders", title: "Webhooks, MCP and widgets", description: "Signed webhooks, the MCP server, embeddable cards.", keywords: "webhooks mcp widget embed badge borrow widget",
    body: () => (<>
      <Cards items={[
        ["Webhooks", "Signed pushes for wallet health, liquidations, oracles and incidents.", "/webhooks"],
        ["MCP server", "Amphora's data as tools for any MCP client.", "/mcp"],
        ["Widgets", "Safe-LTV card and the Borrow via Amphora card.", "/widget"],
        ["Badges", "Live safety-grade badges.", "/badges"],
        ["Data hub", "History as CSV or JSON.", "/data"]
      ]} />
    </>)
  },
  // ---------------------------------------------------------------- Reference
  {
    slug: "contracts", group: "Reference", title: "Contracts", description: "Every Amphora contract, what it does and its status.", keywords: "contracts addresses audit deploy security",
    body: () => (<>
      <Table head={["Contract", "Does", "Address (HyperEVM unless noted)"]} rows={[
        ["AmphoraProtector", "Auto-protect (Morpho)", <><A href="https://hyperevmscan.io/address/0x523E1Af5654C36d1e7A69Da7e03a2B1314fF6819"><C>0x523E…6819</C></A></>],
        ["AmphoraStops", "Stop-loss and take-profit (Morpho)", <><A href="https://hyperevmscan.io/address/0xCFD3e4834c1D9D9d4e64Eeb5AF34728E4C04282f"><C>0xCFD3…282f</C></A></>],
        ["AmphoraPreLiquidator", "Soft liquidation (Morpho)", <><A href="https://hyperevmscan.io/address/0xb271dD6E3683e58cc8bB994FDDF66a1868f015c6"><C>0xb271…15c6</C></A></>],
        ["AmphoraRefinancer", "Auto-refinance within Morpho", <><A href="https://hyperevmscan.io/address/0x3601fFAb67019Cb1a804d60c4Eb3635a2ae7894E"><C>0x3601…894E</C></A></>],
        ["AmphoraAutoRefi", "Auto-refinance across lenders", <><A href="https://hyperevmscan.io/address/0x0D252Ec5cB7fD15Ce762b14544b242d61CbF44Bb"><C>0x0D25…44Bb</C></A></>],
        ["AmphoraMorphoSwap", "Collateral swap, leverage, close on Morpho", <><A href="https://hyperevmscan.io/address/0xFCf3753976f401C514211A24f3294F1794D7042E"><C>0xFCf3…042E</C></A></>],
        ["AmphoraMigrator", "Debt swap, lender moves, Felix moves, wallet transfer", <><A href="https://hyperevmscan.io/address/0xFda12Fc23f7A6B844861911aFD47b6a913E4dFe0"><C>0xFda1…dFe0</C></A></>],
        ["AmphoraAaveGuard", "Guard for HyperLend and HypurrFi", <><A href="https://hyperevmscan.io/address/0x05Da6366390C51248628f3c26766630EB6aB8D1c"><C>0x05Da…8D1c</C></A></>],
        ["AmphoraFelixGuard", "Guard for Felix troves", <><A href="https://hyperevmscan.io/address/0x6e1Cf97AAad2624Ed289621D45AF84157D6873A8"><C>0x6e1C…73A8</C></A></>],
        ["AmphoraAutoYield", "Auto-yield and auto-repay", <><A href="https://hyperevmscan.io/address/0x95156eF9CF5280762Dc9e3Bf30708C6458C2a99b"><C>0x9515…a99b</C></A></>],
        ["AmphoraYieldToHype", "Interest to HYPE (principal stays in the vault)", <><A href="https://hyperevmscan.io/address/0xce7c147f50eb2b60d7f866c7C5184C8511cD51d2"><C>0xce7c…51d2</C></A></>],
        ["AmphoraRateOrder", "Borrow limit orders", <><A href="https://hyperevmscan.io/address/0x1FA5Ffd68ff17dCeC49C5D5BdEa36BabdF2918EE"><C>0x1FA5…18EE</C></A></>],
        ["AmphoraLiquidator", "Amphora's own Morpho liquidations", <><A href="https://hyperevmscan.io/address/0x524a479C40cDD4Eba9fD66EdCB4484E40065D617"><C>0x524a…D617</C></A></>],
        ["AmphoraRiskOracle", "Publishes safe LTV on Elysium", <><A href="https://elysium.kinetiq.xyz/explorer/address/0x0200E52eb881926e2E5182F61c9F1516a7F6eB16"><C>0x0200…eB16</C></A></>],
        ["Amphora USDC vault", "Amphora's own Morpho vault (MetaMorpho V1.1, deployed from Morpho's audited factory)", <><A href="https://hyperevmscan.io/address/0x50938b0AFAE5D23fDdC57332bBEFE6aA366f5E6E"><C>0x5093…5E6E</C></A></>],
        ["AmphoraMorphoOracle", "Prices USOL for Amphora's USDC/USOL Morpho market from Hyperliquid's SOL oracle price (no owner)", <><A href="https://hyperevmscan.io/address/0x778E4908fbca9aB5C5219c8e89a372bD1E507415"><C>0x778E…7415</C></A></>],
        ["Morpho market USDC / USOL · 62.5%", "Amphora's own isolated Morpho market (immutable, no admin)", <><A href="https://app.morpho.org/hyperevm/market/0x77dac3bb30f03174f64a8a67995bdd5e95d740603d43dda49c1084d18d6c16a0"><C>0x77da…16a0</C></A></>],
        ["AmphoraMarket", "Amphora's own lending pools", "After an independent review"]
      ]} />
      <P>Every contract above is verified on Sourcify and owned by Amphora&apos;s admin Safe (the vault&apos;s code is Morpho&apos;s own, verified through its factory). Source, tests and self-review notes are in the <A href="https://github.com/AmphoraMarkets/Amphora/tree/main/contracts">repository</A>; security model and reporting: <A href="/security">Security</A>.</P>
    </>)
  },
  {
    slug: "data-sources", group: "Reference", title: "Data sources and networks", description: "Where the numbers come from; chain details.", keywords: "data sources network chain id rpc elysium hyperevm",
    body: () => (<>
      <UL>
        <li>HyperCore: Hyperliquid info API (books, contexts, funding, candles, accounts).</li>
        <li>Lenders: their contracts on HyperEVM directly, plus DefiLlama for rates and Morpho&apos;s API for market metadata.</li>
        <li>Swaps: KyberSwap aggregator. Prices for the app: Hyperliquid mids.</li>
      </UL>
      <Table head={["Network", "Chain ID", "RPC", "Gas"]} rows={[["HyperEVM", "999", "https://rpc.hyperliquid.xyz/evm", "HYPE"], ["Elysium (Kinetiq)", "99901", "https://rpc.elysium.kinetiq.xyz", "HYPE"]]} />
    </>)
  },
  {
    slug: "faq", group: "Reference", title: "FAQ", description: "Short answers to common questions.", keywords: "faq fee custody keeper safe",
    body: () => (<>
      <Table head={["Question", "Answer"]} rows={[
        ["Does Amphora hold my funds?", "No. You sign from your wallet; loans live on the lenders' contracts."],
        ["Are there fees?", "No Amphora fee on routes, swaps or automations today."],
        ["What if the keeper stops?", "Automations pause; nothing moves. Your loans stay as they are, so keep alerts on."],
        ["Can the keeper take my funds?", "No. It can only call the rules you set; payouts always go to you."],
        ["Why is a button missing?", "Its contract is not deployed yet, or it does not apply to that lender or loan."],
        ["How do I find a page fast?", "Press ⌘K, Ctrl+K or / in the app, or tap the search icon, and type a page, an action such as revoke, or a coin."],
        ["Dark mode?", "The site follows your device. Pick light or dark with the moon or sun button in the footer or the app bar; the choice is remembered in this browser."],
        ["Where do I see announcements?", "On /status and as a thin banner at the top of every page while one is active."]
      ]} />
      <P>More in the <A href="/help">Help center</A>.</P>
    </>)
  }
];

export const bySlug = (s: string) => DOCS.find((d) => d.slug === s);
export const searchIndex = () => DOCS.map((d) => ({ slug: d.slug, title: d.title, group: d.group, description: d.description, keywords: d.keywords ?? "" }));
