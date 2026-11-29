# Amphora

**Credit that knows the market.** Amphora is a credit and yield hub on Elysium, the Hyperliquid L2.
Borrow at the best rate across every lender in the Hyperliquid stack, with limits set by real
HyperCore order-book depth, and earn from Hyperliquid funding without giving up custody.

## What's inside

| Area | What it does |
| --- | --- |
| **Landing** (`/`) | Scroll-story site with a WebGL glass vessel and a live order-book landscape. |
| **Markets** (`/app/markets`) | Live safe-LTV per market from HyperCore bid depth at 0.5%, 1%, 2% and 5%. |
| **Borrow** (`/app/borrow`) | Races live borrow rates from HyperLend, HypurrFi and Felix, plus Hock fixed-term loans. |
| **Earn** (`/app/earn`) | Delta-neutral HYPE funding planner with live and 7-day funding. Amphora pools after review. |
| **Dashboard** (`/app`) | HYPE on Elysium and HyperEVM plus Hyperliquid positions for a connected wallet. |
| **Risk API** (`/api/risk`) | Open JSON with the same safe-LTV data, for any builder. |
| **Contracts** (`/contracts`) | `AmphoraMarket`, a guarded isolated lending market. Not deployed. |

## Risk engine

Safe LTV comes from how much the market can absorb, not from an oracle price alone:

```
depth2 = USD bids within 2% of mid on the HyperCore order book
ltv    = 0.30 + 0.12 * log10(depth2 / 50,000), capped at 70%; 0 below $20k of depth
```

## Data sources

- HyperCore: public Hyperliquid info API (`l2Book`, `metaAndAssetCtxs`, `fundingHistory`, `clearinghouseState`).
- Lender rates: DefiLlama yields API (`/pools`, `/lendBorrow`).
- Elysium: chain ID 99901, RPC `https://rpc.elysium.kinetiq.xyz`.

## Develop

```bash
npm install
npm run dev
```
