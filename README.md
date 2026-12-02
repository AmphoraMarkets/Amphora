<p align="center">
  <img src=".github/assets/banner.png" alt="Amphora: borrow anywhere, stay clear of liquidation" width="100%">
</p>

<p align="center">
  <b>Borrow anywhere. Stay clear of liquidation.</b><br>
  The cheapest loan across every HyperEVM lender, sized to real order-book depth, with a keeper that steps in before liquidation. Plus Amphora's own Morpho vault and market.
</p>

<p align="center">
  <a href="https://amphora.markets"><b>Website</b></a> ·
  <a href="https://amphora.markets/app">App</a> ·
  <a href="https://amphora.markets/docs">Docs</a> ·
  <a href="https://amphora.markets/developers">API</a> ·
  <a href="https://amphora.markets/status">Status</a> ·
  <a href="https://x.com/AmphoraMarkets">X</a>
</p>

<p align="center">
  <a href="https://github.com/AmphoraMarkets/Amphora/actions/workflows/smoke.yml"><img src="https://github.com/AmphoraMarkets/Amphora/actions/workflows/smoke.yml/badge.svg" alt="Live site test"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-14213D" alt="MIT license"></a>
  <a href="https://amphora.markets/openapi.json"><img src="https://img.shields.io/badge/API-OpenAPI%203.1-1FB5A6" alt="OpenAPI 3.1"></a>
  <a href="https://amphora.markets/data"><img src="https://img.shields.io/badge/data-CC%20BY%204.0-6AE6CF" alt="Data CC BY 4.0"></a>
</p>

---

## What Amphora does

Amphora compares every lender on HyperEVM live and sets borrow limits from **real order-book depth**, not a fixed table. You sign every transaction in your own wallet; loans and deposits stay in the lenders themselves.

| | |
|---|---|
| **Borrow** | Races HyperLend, HypurrFi, Felix, Morpho and Euler for HYPE, kHYPE, BTC and ETH collateral and routes to the cheapest open offer. Large loans can be split across lenders. |
| **Safe LTV** | A borrow limit per asset from the bids within 0.5–5% of the Hyperliquid mid price, capped at 70%. Shown with liquidation price and the chance of touching it in 7 and 30 days. |
| **Protect and automate** | Auto-protect, stop-loss and take-profit, auto-refinance, rate orders and pre-liquidation, each within a permission you grant and can revoke. |
| **Earn** | Staking, lending pools, Pendle fixed yield, curated Morpho and Felix vaults and the delta-neutral HYPE funding trade, compared on live rates. |
| **Risk data** | Liquidation radar, lender and vault X-rays, safety grades, oracle checks, bad debt, parameter changes, head-to-head lender comparisons. |
| **For builders** | Open read-only REST API with an OpenAPI spec, TypeScript SDK, webhooks, a live stream, an MCP server and an embeddable LTV widget. |

## How safe LTV works

```text
depth₂   = USD bids within 2% of mid on the HyperCore order book
safe LTV = 0.30 + 0.12 · log10(depth₂ / 50,000), capped at 70%; 0 below $20k of depth
```

The idea: a limit should depend on how much selling the market can absorb when a large loan is liquidated, not only on the oracle price. The full method, the depth bands and the safety grades are in the [risk docs](https://amphora.markets/docs/risk-engine).

## Architecture

```mermaid
flowchart LR
  W[Your wallet] -- signs --> L[(Lenders on HyperEVM<br/>HyperLend · HypurrFi · Felix · Morpho · Euler)]
  W -- grants a limited permission --> C[Amphora contracts<br/>guards · stops · refinance · rate orders]
  K[Keepers<br/>Vercel Schedules] -- act within the permission --> C
  C --> L
  H[HyperCore order book<br/>Hyperliquid API] --> R[Risk engine<br/>safe LTV · grades]
  R --> A[Web app · API · SDK · MCP]
  L --> A
```

- **Non-custodial.** The app builds transactions; your wallet signs them. Contracts hold no user deposits.
- **Guarded launch.** Every automation has a per-position limit, an emergency stop and two-step ownership meant for a multisig. Live state: [/launch](https://amphora.markets/launch).
- **Watched.** [/status](https://amphora.markets/status) checks chains, data, routing, keepers and contract roles every few minutes, with 90-day uptime and an incidents RSS feed.

## Repository

```text
app/            Next.js 15 App Router: site, app, API routes (/api/v1 is the public API)
components/     UI: app shell, borrow and earn flows, landing, docs
lib/            Risk engine, lender adapters, keepers, status, share images
contracts/      Solidity sources, Hardhat tests, deploy and hand-over scripts
sdk/            @amphora-markets/sdk, the typed API client
tests/          Playwright: e2e on a HyperEVM fork, layout and accessibility, live-site test
scripts/        Launch check, keeper load test, fork safety, JavaScript size budget
```

## Develop

```bash
npm install
npm run dev            # http://localhost:3000
```

Contracts:

```bash
cd contracts
npm install
npx hardhat test       # 240 tests, including fuzzing and invariants
```

Most pages work without any keys. Keepers, alerts and the status history need the variables listed in [RUNBOOK.md](RUNBOOK.md).

## Quality gates

Every push runs, in CI:

- type check and production build, with a **JavaScript size budget** for key pages;
- contract tests, **Slither** with a reviewed-findings database (new Medium or High fails), and a secret scan;
- Playwright **layout and accessibility** checks (WCAG A/AA) on phone, tablet and desktop, light and dark;
- end-to-end flows against a **HyperEVM fork**.

Every hour a separate job tests the live site and reports to [/status](https://amphora.markets/status).

## Security

The contracts are tested and statically analysed but **have not yet been audited by an outside firm**. Please read [SECURITY.md](SECURITY.md) to report a vulnerability privately, and [AUDIT.md](contracts/AUDIT.md) for scope and known limits. Amphora is software, not financial advice; see the [Terms](https://amphora.markets/terms).

## License

Code: [MIT](LICENSE). Published data: [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
