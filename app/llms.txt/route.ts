import { SITE } from "@/lib/site";
import { DOCS } from "@/components/docs/content";

export const dynamic = "force-static";

/** llms.txt (llmstxt.org): a plain map of Amphora for AI assistants and agents. */
export function GET() {
  const docs = DOCS.map((d) => `- [${d.title}](${SITE}/docs${d.slug ? `/${d.slug}` : ""}): ${d.description}`).join("\n");
  const body = `# Amphora

> Amphora is a non-custodial credit and yield hub for the Hyperliquid stack (Elysium and HyperEVM). It compares every lender live (HyperLend, HypurrFi, Felix, Morpho, Euler), sets borrow limits ("safe LTV") from real HyperCore order-book depth, and offers opt-in automations (auto-protect, stop orders, refinancing) that run only within permissions the wallet grants. Amphora never holds user funds: loans and deposits sit in the lenders themselves.

Key facts:
- Safe LTV is computed from bids within 0.5–5% of the Hyperliquid mid price, never above 70%.
- Every transaction is signed in the user's own wallet; automations can be switched off any time at ${SITE}/app/automations.
- The automation contracts have not yet been audited by an outside firm; they launch with per-position limits and an emergency stop. Current state: ${SITE}/launch
- Not financial advice. Terms: ${SITE}/terms · Privacy: ${SITE}/privacy

## App
- [Dashboard](${SITE}/app): balances, loans across lenders, health factors
- [Borrow](${SITE}/app/borrow): best rate across lenders for HYPE, kHYPE, BTC or ETH collateral
- [Earn](${SITE}/app/earn): staking, lending, fixed yield, vaults and the HYPE funding trade
- [Markets](${SITE}/app/markets): safe LTV and depth for every asset
- [Liquidation radar](${SITE}/radar): loans closest to liquidation on HyperEVM
- [Status](${SITE}/status): live checks and 90-day uptime

## Docs
${docs}

## For developers and agents
- [OpenAPI spec](${SITE}/openapi.json): read-only REST API under ${SITE}/api/v1, open to any origin
- [Developers](${SITE}/developers): API reference, free keys, limits
- [MCP server](${SITE}/mcp): use Amphora data from Claude, ChatGPT or any MCP client
- [Webhooks](${SITE}/webhooks), [Live stream](${SITE}/stream), [Data hub](${SITE}/data) (CC BY 4.0)

## Optional
- [What's new](${SITE}/changelog) · [Security](${SITE}/security) · [Help center](${SITE}/help) · [Source code](https://github.com/AmphoraMarkets/Amphora)
`;
  return new Response(body, { headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "public, max-age=3600" } });
}
