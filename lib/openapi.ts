import { SITE } from "@/lib/site";

/**
 * OpenAPI 3.1 description of Amphora's public, read-only API (/api/v1). Served at /openapi.json and listed on
 * /developers. Keep in step with the rewrites in next.config.mjs.
 */
type Param = { name: string; in: "query" | "path"; required?: boolean; description: string; schema: Record<string, unknown> };
type Op = { summary: string; tag: string; params?: Param[]; schema?: string; example?: string };

const q = (name: string, description: string, schema: Record<string, unknown> = { type: "string" }, required = false): Param => ({ name, in: "query", required, description, schema });
const addr: Param = { name: "address", in: "path", required: true, description: "Wallet address (0x…).", schema: { type: "string", pattern: "^0x[0-9a-fA-F]{40}$" } };
const COLL = ["HYPE", "kHYPE", "BTC", "ETH"];

const OPS: Record<string, Op> = {
  "/risk": { tag: "Risk", summary: "Every asset: safe LTV, liquidation threshold, order-book depth and tier", schema: "RiskList" },
  "/risk/{coin}": { tag: "Risk", summary: "One asset's safe LTV and depth", params: [{ name: "coin", in: "path", required: true, description: "Hyperliquid coin, e.g. HYPE.", schema: { type: "string" } }], schema: "RiskOne", example: "/risk/HYPE" },
  "/rates": { tag: "Rates", summary: "Live borrow quotes across lenders, cheapest open first", params: [q("collateral", "Collateral asset.", { type: "string", enum: COLL, default: "HYPE" }), q("borrow", "Asset to borrow, e.g. USDC, USDT0, feUSD.", { type: "string", default: "USDC" })], schema: "Rates", example: "/rates?collateral=HYPE&borrow=USDC" },
  "/rates/history": { tag: "Rates", summary: "Rate history recorded every 30 minutes (percent APY), up to 90 days", params: [q("borrow", "Borrow asset."), q("supply", "Supply asset (instead of borrow)."), q("days", "Days back, up to 90.", { type: "integer", maximum: 90 })] },
  "/rates/impact": { tag: "Rates", summary: "Borrow APY before and after a borrow of a given size on each lender", params: [q("collateral", "Collateral asset."), q("borrow", "Borrow asset."), q("amount", "Amount in the borrow asset.", { type: "number" }, true)] },
  "/yields": { tag: "Yield", summary: "Supply rates: lending pools and curated Morpho vaults", params: [q("asset", "Asset to supply, e.g. USDC.", { type: "string", default: "USDC" })], example: "/yields?asset=USDC" },
  "/fixed-yield": { tag: "Yield", summary: "Pendle PT markets and their fixed APY" },
  "/real-yield": { tag: "Yield", summary: "Yield split into real income and incentives" },
  "/morpho": { tag: "Yield", summary: "Morpho markets and vaults on HyperEVM" },
  "/funding": { tag: "Markets", summary: "Hyperliquid funding now and over 7 days", params: [q("coin", "Coin.", { type: "string", default: "HYPE" })], schema: "Funding", example: "/funding?coin=HYPE" },
  "/grades": { tag: "Safety", summary: "Safety grades for lenders, markets and vaults", params: [q("compact", "Set to 1 for a short form.")] },
  "/oracles": { tag: "Safety", summary: "Oracle prices compared with Hyperliquid" },
  "/bad-debt": { tag: "Safety", summary: "Bad debt per lender" },
  "/cascade": { tag: "Safety", summary: "What liquidations a price drop would trigger" },
  "/vault-stress": { tag: "Safety", summary: "Stress test of a vault's markets", params: [q("vault", "Vault address.", { type: "string" }, true)] },
  "/sandbox": { tag: "Safety", summary: "Risk sandbox: shock a market or lender and see the outcome", params: [q("kind", "aave or morpho; leave out to list what can be tested."), q("lender", "hyperlend or hypurrfi (kind=aave)."), q("market", "Morpho market id (kind=morpho)."), q("asset", "Asset."), q("shock", "Price change, e.g. -0.2.", { type: "number" }), q("value", "Value for the chosen branch.", { type: "number" }), q("branch", "Which parameter to change.")] },
  "/radar": { tag: "Liquidations", summary: "Loans closest to liquidation and recent liquidations" },
  "/liquidators": { tag: "Liquidations", summary: "Who liquidates on HyperEVM and how much", params: [q("days", "Days back.", { type: "integer" })] },
  "/pending": { tag: "Governance", summary: "Queued parameter changes (timelocks) at the lenders" },
  "/changes": { tag: "Governance", summary: "Recent parameter changes at the lenders" },
  "/incidents": { tag: "Governance", summary: "Protocol incidents on HyperEVM lending" },
  "/curators": { tag: "Governance", summary: "Vault curators and their track record" },
  "/revenue": { tag: "Amphora", summary: "Amphora protocol revenue" },
  "/vault": { tag: "Amphora", summary: "The Amphora vault and a deposit preview", params: [q("size", "Deposit size in USD.", { type: "number" })] },
  "/wallets/{address}/loans": { tag: "Wallets", summary: "Every loan of a wallet with health factors", params: [addr], schema: "Loans" },
  "/wallets/{address}/interest": { tag: "Wallets", summary: "What a wallet earns and pays, per month", params: [addr] }
};

const num = { type: "number" };
const SCHEMAS = {
  Depth: { type: "object", properties: { band: { ...num, description: "Distance from mid, e.g. 0.02 = 2%." }, bidUsd: num, askUsd: num } },
  Asset: {
    type: "object",
    properties: {
      coin: { type: "string" }, mid: num, spreadBps: num, depth: { type: "array", items: { $ref: "#/components/schemas/Depth" } },
      safeLtv: { ...num, description: "Highest LTV Amphora considers safe (0–0.7)." }, liqThreshold: num, tier: { type: "string", enum: ["Deep", "Moderate", "Thin", "Too thin"] },
      fundingApr: num, dayVolumeUsd: num, change24h: num
    }
  },
  RiskList: { type: "object", properties: { method: { type: "string", description: "How safe LTV is computed." }, assets: { type: "array", items: { $ref: "#/components/schemas/Asset" } }, updatedAt: num } },
  RiskOne: { type: "object", properties: { asset: { $ref: "#/components/schemas/Asset" }, updatedAt: num } },
  Quote: {
    type: "object",
    properties: {
      lender: { type: "object", properties: { id: { type: "string" }, name: { type: "string" }, url: { type: "string" }, kind: { type: "string" } } },
      borrowApy: { ...num, description: "Percent." }, maxLtv: num, liquidityUsd: num, borrowSymbol: { type: "string" }, open: { type: "boolean" },
      direct: { type: "boolean", description: "Can be borrowed from Amphora directly." }, note: { type: "string" }, status: { type: "string" }
    }
  },
  Rates: { type: "object", properties: { collateral: { type: "string" }, borrow: { type: "string" }, quotes: { type: "array", items: { $ref: "#/components/schemas/Quote" } } } },
  Funding: { type: "object", properties: { coin: { type: "string" }, nowApr: num, avg7Apr: num, positiveShare: num, markPx: num, points: { type: "array", items: { type: "array", items: num, description: "[time ms, hourly rate]" } } } },
  Loans: { type: "object", description: "Positions on Aave-style lenders, Felix troves and Morpho loans, each with a health factor.", additionalProperties: true },
  Error: { type: "object", properties: { error: { type: "string" } } }
};

export function openApi() {
  const paths: Record<string, unknown> = {};
  for (const [path, op] of Object.entries(OPS)) {
    paths[path] = {
      get: {
        tags: [op.tag], summary: op.summary, operationId: path.replace(/[{}]/g, "").split("/").filter(Boolean).map((s, i) => (i ? s[0].toUpperCase() + s.slice(1) : s)).join("").replace(/-(\w)/g, (_, c) => c.toUpperCase()),
        parameters: op.params ?? [],
        responses: {
          200: { description: "OK", content: { "application/json": { schema: op.schema ? { $ref: `#/components/schemas/${op.schema}` } : { type: "object", additionalProperties: true } } } },
          400: { description: "Bad request", content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } } },
          429: { description: "Rate limited. Without a key: 240 calls a minute per IP; with a key: 5x." }
        },
        ...(op.example ? { "x-example": `${SITE}/api/v1${op.example}` } : {})
      }
    };
  }
  return {
    openapi: "3.1.0",
    info: { title: "Amphora API", version: "1.0.0", description: "Read-only HyperEVM credit data: safe LTV from order-book depth, live borrow rates, yields, safety grades, liquidations and wallet loans. Open to any origin; a free key raises the limits.", license: { name: "Data CC BY 4.0", url: "https://creativecommons.org/licenses/by/4.0/" } },
    servers: [{ url: `${SITE}/api/v1` }],
    security: [{}, { apiKey: [] }],
    tags: ["Risk", "Rates", "Yield", "Markets", "Safety", "Liquidations", "Governance", "Wallets", "Amphora"].map((name) => ({ name })),
    paths,
    components: { schemas: SCHEMAS, securitySchemes: { apiKey: { type: "apiKey", in: "header", name: "x-api-key", description: "Optional. Get one free on /developers." } } }
  };
}

export const OPEN_API_OPS = OPS;
