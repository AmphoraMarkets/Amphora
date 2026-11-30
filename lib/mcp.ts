import { encodeFunctionData, parseUnits, type Address } from "viem";
import { loadLenderData, quotesFor, COLLATERALS, BORROWS, type CollateralKey, type BorrowKey } from "./rates";
import { lendOffers, LEND_ASSETS, type LendAsset } from "./lend";
import { grades } from "./grades";
import { cascade } from "./cascade";
import { loadRisk } from "./riskdata";
import { loansOf } from "./alerts";
import { AAVE_MARKETS, erc20Abi, poolAbi } from "./aave";
import { vaultAbi } from "./morpho";
import { SITE } from "./site";

/**
 * Amphora's MCP server (Model Context Protocol, Streamable HTTP, stateless JSON responses) so AI agents can read
 * HyperEVM lending data and prepare transactions for their user to sign. Read-only on Amphora's side: it never holds
 * keys or sends transactions; "prepare_lend" returns unsigned calls plus a link to do the same in the app.
 */
export const SERVER = { name: "amphora", version: "1.0.0" };
export const PROTOCOL = "2025-06-18";

type Tool = { name: string; description: string; inputSchema: Record<string, unknown>; run: (a: Record<string, unknown>) => Promise<unknown> };
const enumOf = (o: object) => ({ type: "string", enum: Object.keys(o) });
const round = (n: number, d = 2) => Math.round(n * 10 ** d) / 10 ** d;

export const TOOLS: Tool[] = [
  {
    name: "borrow_rates",
    description: "Live borrow rates on HyperEVM lenders (HyperLend, HypurrFi, Felix, Morpho, Euler) for a collateral and loan asset, cheapest first, with max LTV, available liquidity and Amphora's A–D safety grade.",
    inputSchema: { type: "object", properties: { collateral: enumOf(COLLATERALS), borrow: enumOf(BORROWS) }, required: ["collateral", "borrow"] },
    run: async (a) => {
      const [rows, gs] = await Promise.all([loadLenderData(), grades().catch(() => [])]);
      const g = new Map(gs.map((x) => [x.key, x.grade]));
      const qs = quotesFor(rows, a.collateral as CollateralKey, a.borrow as BorrowKey).sort((x, y) => Number(y.open !== false) - Number(x.open !== false) || x.borrowApy - y.borrowApy);
      return { collateral: a.collateral, borrow: a.borrow, link: `${SITE}/app/borrow?collateral=${a.collateral}&borrow=${a.borrow}`, quotes: qs.map((q) => ({ lender: q.lender.name, borrowApyPct: round(q.borrowApy), maxLtv: round(q.maxLtv, 3), liquidityUsd: Math.round(q.liquidityUsd), open: q.open !== false, note: q.note, grade: g.get(q.lender.id === "morpho" && q.market ? `morpho:${q.market.id.toLowerCase()}` : q.lender.id) ?? null })) };
    }
  },
  {
    name: "lend_rates",
    description: "Where to lend an asset on HyperEVM: HyperLend/HypurrFi pools and curated Morpho vaults with supply APY, size, how much can be withdrawn now and safety grade.",
    inputSchema: { type: "object", properties: { asset: enumOf(LEND_ASSETS) }, required: ["asset"] },
    run: async (a) => {
      const [os, gs] = await Promise.all([lendOffers(a.asset as LendAsset), grades().catch(() => [])]);
      const g = new Map(gs.map((x) => [x.key, x.grade]));
      return { asset: a.asset, link: `${SITE}/app/earn?tab=pools&asset=${a.asset}`, offers: os.sort((x, y) => Number(y.open) - Number(x.open) || y.apy - x.apy).map((o) => ({ id: o.vault ?? o.lenderId, name: o.name, kind: o.kind, supplyApyPct: round(o.apy), tvlUsd: Math.round(o.tvlUsd), open: o.open, withdrawableShare: o.liquidShare != null ? round(o.liquidShare, 3) : null, grade: g.get(o.vault ? `vault:${o.vault.toLowerCase()}` : o.lenderId) ?? null })) };
    }
  },
  {
    name: "safety_grades",
    description: "Amphora's A–D safety grades for HyperEVM lenders, Morpho markets and vaults, with the checks behind each (oracle, liquidation depth, bad debt, withdrawals, concentration).",
    inputSchema: { type: "object", properties: { kind: { type: "string", enum: ["lender", "morpho", "vault"] } } },
    run: async (a) => ({ link: `${SITE}/grades`, grades: (await grades()).filter((g) => !a.kind || g.kind === a.kind).map((g) => ({ key: g.key, name: g.name, kind: g.kind, grade: g.grade, score: Math.round(g.score * 100), sizeUsd: Math.round(g.sizeUsd), checks: g.checks.map((c) => ({ check: c.label, score: Math.round(c.score * 100), note: c.note })) })) })
  },
  {
    name: "liquidation_map",
    description: "How much collateral HyperEVM lenders would sell if HYPE, BTC or ETH fell 5% to 50%, against Hyperliquid bid depth within 5%, and the drop at which selling would outrun the book.",
    inputSchema: { type: "object", properties: {} },
    run: async () => { const c = await cascade(); return { link: `${SITE}/liquidation-map`, coins: c.coins.map((k) => ({ coin: k.coin, price: k.mid, bidDepth5Usd: Math.round(k.bidDepth5), sellingOutrunsBookAt: k.firstOverDepth, steps: k.steps.map((s) => ({ dropPct: Math.round(s.drop * 100), soldUsd: Math.round(s.soldUsd), loans: s.positions })) })) }; }
  },
  {
    name: "collateral_risk",
    description: "Amphora's depth-based safe LTV and liquidation line for a Hyperliquid-traded collateral coin (HYPE, BTC, ETH and other top coins), from live order-book depth.",
    inputSchema: { type: "object", properties: { coin: { type: "string", description: "e.g. HYPE, BTC, ETH" } }, required: ["coin"] },
    run: async (a) => {
      const r = (await loadRisk(14)).find((x) => x.coin.toUpperCase() === String(a.coin).toUpperCase());
      return r ? { coin: r.coin, price: r.mid, safeLtv: round(r.safeLtv, 3), liquidationLine: round(r.liqThreshold, 3), tier: r.tier, bidDepthUsd: Object.fromEntries(r.depth.map((d) => [`${d.band * 100}%`, Math.round(d.bidUsd)])) } : { error: "Coin not scored" };
    }
  },
  {
    name: "wallet_loans",
    description: "A wallet's open loans on HyperLend, HypurrFi, Felix and Morpho with health factors (below 1 is liquidatable).",
    inputSchema: { type: "object", properties: { address: { type: "string", pattern: "^0x[0-9a-fA-F]{40}$" } }, required: ["address"] },
    run: async (a) => { const ls = await loansOf(String(a.address) as `0x${string}`); return { address: a.address, link: `${SITE}/app`, loans: ls.map((l) => ({ loan: l.label, healthFactor: round(l.hf, 3) })) }; }
  },
  {
    name: "prepare_lend",
    description: "Unsigned transactions to lend an amount of an asset into a HyperLend/HypurrFi pool or a Morpho vault (approve, then supply/deposit) for the user's wallet to sign on HyperEVM (chain 999). Use lend_rates first to pick `target` (lender id or vault address).",
    inputSchema: { type: "object", properties: { asset: { type: "string", enum: Object.keys(LEND_ASSETS).filter((k) => !LEND_ASSETS[k as LendAsset].native) }, amount: { type: "number", exclusiveMinimum: 0 }, target: { type: "string", description: "hyperlend, hypurrfi or a Morpho vault address" }, wallet: { type: "string", pattern: "^0x[0-9a-fA-F]{40}$" } }, required: ["asset", "amount", "target", "wallet"] },
    run: async (a) => {
      const asset = LEND_ASSETS[a.asset as LendAsset];
      if (!asset || asset.native) return { error: "Unsupported asset (wrap HYPE to WHYPE first, or use the app)." };
      const offers = await lendOffers(a.asset as LendAsset);
      const t = String(a.target).toLowerCase();
      const o = offers.find((x) => (x.vault ?? x.lenderId).toLowerCase() === t);
      if (!o || !o.open) return { error: "Target not found or not accepting deposits for this asset." };
      const wei = parseUnits(String(a.amount), asset.decimals);
      const spender = (o.vault ?? AAVE_MARKETS[o.lenderId].pool) as Address;
      const deposit = o.vault ? encodeFunctionData({ abi: vaultAbi, functionName: "deposit", args: [wei, a.wallet as Address] }) : encodeFunctionData({ abi: poolAbi, functionName: "supply", args: [asset.address, wei, a.wallet as Address, 0] });
      return {
        chainId: 999, summary: `Lend ${a.amount} ${a.asset} to ${o.name} at about ${round(o.apy)}% APY`,
        transactions: [
          { to: asset.address, value: "0", data: encodeFunctionData({ abi: erc20Abi, functionName: "approve", args: [spender, wei] }), description: `Approve ${a.asset}` },
          { to: spender, value: "0", data: deposit, description: o.vault ? `Deposit into ${o.name}` : `Supply to ${o.name}` }
        ],
        orInApp: `${SITE}/app/earn?tab=pools&asset=${a.asset}`
      };
    }
  }
];

type Req = { jsonrpc: "2.0"; id?: string | number | null; method: string; params?: Record<string, unknown> };
const ok = (id: Req["id"], result: unknown) => ({ jsonrpc: "2.0", id, result });
const fail = (id: Req["id"], code: number, message: string) => ({ jsonrpc: "2.0", id, error: { code, message } });

export async function handle(req: Req): Promise<object | null> {
  if (!req || req.jsonrpc !== "2.0" || typeof req.method !== "string") return fail(null, -32600, "Invalid request");
  if (req.id === undefined) return null; // notification
  switch (req.method) {
    case "initialize":
      return ok(req.id, { protocolVersion: typeof req.params?.protocolVersion === "string" ? req.params.protocolVersion : PROTOCOL, capabilities: { tools: { listChanged: false } }, serverInfo: SERVER, instructions: "HyperEVM lending data from Amphora: rates, safety grades, liquidation map, wallet loans, and unsigned lend transactions. Data, not advice; the user signs any transaction." });
    case "ping": return ok(req.id, {});
    case "tools/list": return ok(req.id, { tools: TOOLS.map(({ name, description, inputSchema }) => ({ name, description, inputSchema })) });
    case "tools/call": {
      const t = TOOLS.find((x) => x.name === req.params?.name);
      if (!t) return fail(req.id, -32602, `Unknown tool ${String(req.params?.name)}`);
      try {
        const out = await t.run((req.params?.arguments as Record<string, unknown>) ?? {});
        return ok(req.id, { content: [{ type: "text", text: JSON.stringify(out) }], structuredContent: out, isError: !!(out as { error?: string })?.error });
      } catch (e) {
        return ok(req.id, { content: [{ type: "text", text: `Error: ${String((e as Error).message).slice(0, 200)}` }], isError: true });
      }
    }
    default: return fail(req.id, -32601, `Method not found: ${req.method}`);
  }
}
