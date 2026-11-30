/** Public changelog. Newest first; `id` must increase so the in-app "new" dot knows what a visitor has seen. */
export type Release = { id: number; date: string; title: string; tag: "New" | "Improved" | "Security"; items: string[] };

export const CHANGELOG: Release[] = [
  {
    id: 31, date: "2026-11-30", title: "Quick search, honest error states and an open API spec", tag: "Improved",
    items: [
      "Quick search in the app: press ⌘K, Ctrl+K or /, or tap the search icon, to jump to any page, action or market.",
      "Borrow and Earn now say plainly when a price or rate feed is slow or down, with a Try again button, instead of showing zeros.",
      "The public API has an OpenAPI spec at /openapi.json and a reference on the Developers page.",
      "Terms and Privacy pages spell out what Amphora is, the risks, and exactly what is stored."
    ]
  },
  {
    id: 30, date: "2026-11-30", title: "Dark mode everywhere, a launch page and 90-day uptime", tag: "New",
    items: [
      "Dark mode across the whole site, following your device until you pick a theme.",
      "/launch shows what is live, keeper status, launch limits, every contract with its owner, and where the security review stands.",
      "/status now shows 90 days of uptime per group and has an incidents RSS feed.",
      "Pages shared on X or chat apps show their own preview, with live numbers on Radar, Status and each market."
    ]
  },
  {
    id: 29, date: "2026-11-30", title: "A new look, and a faster app", tag: "Improved",
    items: [
      "New design: a compact top bar, cleaner type and one footer across every page.",
      "The app opens faster on phones: pages you have not opened yet load in the background once it is idle.",
      "Keyboard and screen-reader fixes: skip to content, a proper phone menu, readable labels."
    ]
  },
  {
    id: 28, date: "2026-11-30", title: "Rate orders, loan transfers, curator tools and an emergency button", tag: "New",
    items: [
      "Rate orders: borrow automatically once a lender's rate drops to your target.",
      "Move a loan to another wallet (a Safe, a hardware wallet) in one transaction; the receiving wallet says yes first.",
      "Curator tools: create a Morpho market or your own vault, checked against Amphora's depth line.",
      "Emergency button: close every loan with its own collateral in one go."
    ]
  },
  {
    id: 27, date: "2026-11-30", title: "Hands-free credit: auto-refinance, auto-yield, auto-repay", tag: "New",
    items: [
      "Auto-refinance across lenders: your loan moves between HyperLend, HypurrFi and Morpho when one is cheaper by your margin.",
      "Auto-yield: your vault deposit moves to the best paying vault you picked, at most once a day.",
      "Auto-repay: what your deposit earns pays down your loan in the same token; the principal stays.",
      "Backtest a loan: what the last 30/60/90 days would have done to it on every lender.",
      "Borrow widget: other sites can embed a live 'Borrow via Amphora' card."
    ]
  },
  {
    id: 26, date: "2026-11-30", title: "Felix guards, Felix moves, split borrows and loan hedges", tag: "New",
    items: [
      "Auto-protect, stop-loss and take-profit for Felix troves on the HYPE and kHYPE branches.",
      "Move a Morpho, HyperLend or HypurrFi loan into a Felix trove at the rate you choose, in one transaction.",
      "Split borrow: a large borrow is spread over HyperLend, HypurrFi and Morpho for the lowest blended rate.",
      "Morpho Public Allocator: a borrow on a market short of liquidity first pulls it in from vaults.",
      "Hedge your loans: one click shorts HYPE on Hyperliquid sized to your HYPE collateral."
    ]
  },
  {
    id: 25, date: "2026-11-30", title: "Debt swap, loan moves, Safe App and a live stream", tag: "New",
    items: [
      "Debt swap: change what a Morpho, HyperLend or HypurrFi loan is owed in (USDC ↔ USD₮0) in one transaction, collateral untouched.",
      "Move a HyperLend or HypurrFi loan to Morpho in one transaction, picking the cheapest market for the same pair.",
      "Safe App: add Amphora to your Safe on HyperEVM and every multi-step action becomes one Safe transaction.",
      "Live stream: a WebSocket feed of rates, wallet health, the liquidation radar and status for bots and dashboards."
    ]
  },
  {
    id: 24, date: "2026-11-30", title: "HyperLend guards, Felix tools and vault stress tests", tag: "New",
    items: [
      "Auto-protect, stop-loss and take-profit now cover HyperLend and HypurrFi loans too (switch on once deployed).",
      "Felix redemption radar: how much debt is in front of your trove, and auto-rate to keep it covered.",
      "Felix Stability Pools in Earn: deposit feUSD, earn interest and liquidation gains.",
      "Vault stress test: what each Morpho vault's depositors would lose if HYPE, BTC or ETH fell 20/40/60%."
    ]
  },
  {
    id: 23, date: "2026-11-30", title: "Stops, treasury mode and open books", tag: "New",
    items: [
      "Stop-loss and take-profit for Morpho positions: the whole position closes when the oracle hits your price (switches on once deployed).",
      "Treasury mode for DAOs and funds: several wallets, one written risk policy, alerts on breaches and a printable report.",
      "Liquidator analytics: who liquidates on HyperEVM, how much and what they keep.",
      "Revenue: every dollar Amphora earns, with the gas it cost and a link to the chain."
    ]
  },
  {
    id: 22, date: "2026-11-30", title: "Pending changes, incidents, data hub and API keys", tag: "New",
    items: [
      "Pending vault changes: what Morpho curators have queued behind their timelock, with countdowns and alerts to holders.",
      "Incident pages open by themselves for large liquidations, oracles far off and bad debt jumps, with a timeline.",
      "Data hub: rates, grades, bad debt, liquidations, changes and oracle incidents as CSV or JSON.",
      "Developer portal: free API keys with 5x limits and a usage view.",
      "Amphora's own Morpho liquidator, needing no capital (switches on once deployed)."
    ]
  },
  {
    id: 21, date: "2026-11-30", title: "Curators, a risk sandbox and an MCP server", tag: "New",
    items: [
      "Curator scorecard: Morpho curators on HyperEVM compared on what they lend to, paid vs shown yield and activity.",
      "Risk sandbox: test a liquidation threshold, LLTV or Felix MCR change against every known position before shipping it.",
      "Your spot on the liquidation map: the dashboard shows where each of your loans sits in a market-wide cascade.",
      "Live safety-grade badges for lenders, markets and vaults to embed anywhere.",
      "Amphora MCP server: connect Claude or any AI agent to HyperEVM rates, grades and risk."
    ]
  },
  {
    id: 20, date: "2026-11-30", title: "Grades everywhere, weekly report and auto-refinance", tag: "New",
    items: [
      "Every Borrow and Earn offer now shows its A–D safety grade, with a 'cheapest with safety' sort.",
      "System-risk alerts: a push or webhook when a lender, market or vault's grade falls, or a liquidation cascade gets closer.",
      "State of HyperEVM Credit: a weekly risk report, frozen every Monday, with a share image.",
      "Auto-refinance for Morpho loans: approve the markets your loan may move between; it moves when one is cheaper by your margin (switches on once deployed).",
      "Amphora USDC vault: a Morpho vault run by published rules (grades and order-book depth), launching soon."
    ]
  },
  {
    id: 19, date: "2026-11-30", title: "Liquidation map, safety grades and auto-protect", tag: "New",
    items: [
      "Liquidation map: how much collateral lenders would sell at each HYPE, BTC and ETH drop, against the order book.",
      "Safety grades: A to D for every lender and Morpho market, with the five checks behind each grade.",
      "Real yield: what vaults and pools actually paid over 7, 30 and 90 days next to the APY they showed.",
      "Webhooks: wallet health, liquidations, oracle alerts and parameter changes pushed to your app, signed.",
      "Auto-protect for Morpho loans: pick the LTV to act at and the LTV to return to; the contract enforces both (switches on once deployed)."
    ]
  },
  {
    id: 18, date: "2026-11-30", title: "Oracles, bad debt and the cost of getting out", tag: "New",
    items: [
      "Oracle monitor: every lender oracle on HyperEVM next to Hyperliquid's price, with how long ago it last updated, and alerts when one drifts.",
      "Bad debt tracker: loans whose collateral no longer covers the debt, by lender and market, with a daily trend.",
      "Cost to close now: what selling your collateral for the debt would lose to price impact today, on the dashboard.",
      "Morpho market X-ray: rate curve, vaults lending in, biggest borrowers and how close they are, for every market."
    ]
  },
  {
    id: 17, date: "2026-11-30", title: "See the rules before they bite", tag: "New",
    items: [
      "Rate impact: Borrow shows how your own loan moves each lender's rate, and ranks routes by the rate you would actually pay.",
      "Parameter changes: a public feed of every LTV, threshold, cap, freeze and vault change, with a push when one touches your positions.",
      "Lender X-ray for HyperLend, HypurrFi and Felix: every market's settings, usage, caps and oracle.",
      "Vault X-ray now covers Morpho V2 vaults too.",
      "Yearly report: perps PnL, fees, funding, lending interest and liquidations for a calendar year, as CSV or PDF."
    ]
  },
  {
    id: 16, date: "2026-11-30", title: "Vault X-ray, withdrawal risk and a lighter app", tag: "New",
    items: [
      "Vault X-ray: where every Morpho vault lends, how much can be withdrawn now, caps, fees and risk notes.",
      "Withdrawal-risk alerts and a Busy badge when a pool or vault you lend to is almost fully borrowed.",
      "Rate history for lending too, with 7, 30 and 90-day views and a public API.",
      "Amphora's own soft-liquidation keeper, ready to switch on.",
      "Less JavaScript and fewer repaints: app pages load about twice as light."
    ]
  },
  {
    id: 15, date: "2026-11-30", title: "Soft liquidation, carry scanner and a demo", tag: "New",
    items: [
      "Morpho soft liquidation: opt in per loan so liquidators repay a small slice early, instead of a full liquidation later.",
      "Carry scanner in Earn: borrow a stablecoin on one lender and lend it on another when the spread is positive, sized with a safe LTV.",
      "Try the app without a wallet: a demo portfolio on live prices and rates.",
      "Faster app pages and browser tests for the main flows on every change."
    ]
  },
  {
    id: 14, date: "2026-11-30", title: "One signature, a help center and a status page", tag: "New",
    items: [
      "Batched transactions: on wallets that support EIP-5792, approve + supply, swaps, repays and the Morpho one-transaction tools are simulated together and signed in one prompt.",
      "Help center with guides, a glossary and fixes for failed transactions. Errors in the app now link to the entry that explains them.",
      "Public status page that checks every chain, lender, router and scheduled job each minute, with push alerts for incidents."
    ]
  },
  {
    id: 13, date: "2026-11-29", title: "Security review of the Morpho helper", tag: "Security",
    items: [
      "AmphoraMorphoSwap: reentrancy lock set before any external call, safe approvals for USDT-style tokens, zero-address checks.",
      "17 attack-scenario tests and a randomized campaign of 1,200 operations; results and Slither triage published in AUDIT.md."
    ]
  },
  {
    id: 12, date: "2026-11-29", title: "Full vaults and cleaner Earn", tag: "Improved",
    items: ["Morpho vault caps are read on-chain: full vaults are marked, the room left is shown, and deposits above it are blocked before you sign."]
  },
  {
    id: 11, date: "2026-11-29", title: "Liquidation radar and combined risk", tag: "New",
    items: [
      "Public liquidation radar across HyperLend, HypurrFi, Felix and Morpho, built from Amphora's own on-chain index.",
      "Loans and Hyperliquid perps side by side: which one liquidates first on a fall or a rise.",
      "Low-gas warning with a one-signature HYPE top-up from Hyperliquid spot."
    ]
  },
  {
    id: 10, date: "2026-11-29", title: "Public API, SDK and numbers", tag: "New",
    items: ["Versioned public API (v1) with CORS and a zero-dependency TypeScript SDK.", "Public /numbers page: wallets, transactions, volume and the cheapest USDC rate day by day.", "Per-IP rate limits on every API route."]
  },
  {
    id: 9, date: "2026-11-29", title: "Alerts that cover everything", tag: "New",
    items: ["Liquidation alerts every 5 minutes with one-tap rescue.", "Price alerts for HYPE, BTC and ETH.", "A Monday summary of net interest, lowest health and the cheapest loan."]
  },
  {
    id: 8, date: "2026-11-29", title: "Morpho and Euler in the route race", tag: "New",
    items: ["Morpho isolated markets: borrow, repay, add and withdraw from the wallet; vault deposits in Earn.", "One-transaction collateral swap, leverage and close on Morpho (rolling out once the helper is live).", "Euler vaults read on-chain."]
  },
  {
    id: 7, date: "2026-11-29", title: "Manage loans without leaving Amphora", tag: "New",
    items: ["Repay with collateral in health-safe rounds.", "Swap the collateral under a loan.", "Every HyperEVM step is simulated first, with a preview of balance changes."]
  },
  {
    id: 6, date: "2026-11-29", title: "Earn grows up", tag: "New",
    items: ["Pendle fixed yield, kHYPE staking, leverage loop and the delta-neutral hedge.", "Strategy calculator comparing hold, stake, lend, fixed and looped over your horizon."]
  },
  {
    id: 5, date: "2026-11-29", title: "Felix, Elysium and history", tag: "New",
    items: ["Felix troves: open with HYPE, kHYPE or BTC and manage them in-app.", "Elysium tab with the native HYPE bridge and a withdrawal tracker.", "History of PnL, funding, interest and transactions."]
  },
  {
    id: 4, date: "2026-11-29", title: "Refinance and the dashboard", tag: "New",
    items: ["Spot a cheaper lender for an open loan and move it in one guided flow.", "Cross-lender dashboard with live health, net interest and CSV export."]
  },
  {
    id: 3, date: "2026-11-29", title: "Installable app, dark mode and share cards", tag: "Improved",
    items: ["Install Amphora on your phone (PWA).", "Dark mode.", "Share cards for PnL and safe LTV."]
  },
  {
    id: 2, date: "2026-11-29", title: "Risk oracle and price feeds", tag: "New",
    items: ["AmphoraRiskOracle on Elysium publishes safe LTVs on-chain.", "HyperCore and kHYPE price feeds with a deviation guard."]
  },
  {
    id: 1, date: "2026-11-29", title: "Amphora v0.1", tag: "New",
    items: ["Depth-aware risk engine, borrow aggregator across the Hyperliquid stack, Earn and the dashboard."]
  }
];

export const LATEST_RELEASE = CHANGELOG[0].id;
