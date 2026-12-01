import { get, put } from "@vercel/blob";
import { encodeAbiParameters, encodeFunctionData, keccak256, parseAbi, toHex, type Address, type Hex, type PublicClient } from "viem";
import { evm } from "./onchain";
import { swapBuild, swapQuote } from "./swap";

/**
 * Route canary: every hour, the swaps the keepers depend on (selling seized or protected collateral, debt swaps) are
 * quoted, built and executed as an eth_call on live HyperEVM from a throwaway address. Token balance and router
 * allowance are faked with a state override, so nothing is spent. A route that would revert shows on /status before
 * a real loan needs it.
 */
const CANARY = "0x00000000000000000000000000000000c0ffee01" as Address;
const T = {
  WHYPE: "0x5555555555555555555555555555555555555555",
  kHYPE: "0xfD739d4e423301CE9385c1fb8850539D657C296D",
  USDC: "0xb88339CB7199b77E23DB6E890353E22632Ba630f",
  USDT0: "0xB8CE59FC3717ada4C02eaDF9682A9e934F625ebb",
  feUSD: "0x02c6a2fA58cC01A18B8D9E00eA48d65E4dF26c70"
} as const satisfies Record<string, Address>;
// Built in a function: Next's file tracer chokes on BigInt arithmetic in module-level array literals.
const units = (n: number, decimals: number) => BigInt(n) * 10n ** BigInt(decimals);
export const canaryPairs = (): { name: string; tin: Address; tout: Address; amount: bigint }[] => [
  { name: "kHYPE → USDC (pre-liquidation, stops)", tin: T.kHYPE, tout: T.USDC, amount: units(50, 18) },
  { name: "WHYPE → USDC (guards, protect)", tin: T.WHYPE, tout: T.USDC, amount: units(50, 18) },
  { name: "WHYPE → feUSD (Felix guard)", tin: T.WHYPE, tout: T.feUSD, amount: units(50, 18) },
  { name: "USDC → USD₮0 (debt swap)", tin: T.USDC, tout: T.USDT0, amount: units(2000, 6) },
  { name: "USD₮0 → USDC (debt swap)", tin: T.USDT0, tout: T.USDC, amount: units(2000, 6) }
];

const erc20 = parseAbi(["function balanceOf(address) view returns (uint256)", "function allowance(address,address) view returns (uint256)"]);
// OpenZeppelin v5 upgradeable ERC20 keeps its mappings in a namespaced slot (ERC-7201).
const OZ5 = BigInt("0x52c63247e1f47db19d5ce0460030c497f067ca4cebf71ba98eeadabe20bace00");
// Plain layouts put balances in an early slot; OpenZeppelin v4 upgradeable ones after a 50-slot gap (slot 51).
const bases = () => { const b: bigint[] = []; for (let i = 0; i < 70; i++) b.push(BigInt(i)); b.push(OZ5); return b; };
const mapSlot = (key: Address, slot: bigint) => keccak256(encodeAbiParameters([{ type: "address" }, { type: "uint256" }], [key, slot]));
const nestSlot = (a: Address, b: Address, slot: bigint) => keccak256(encodeAbiParameters([{ type: "address" }, { type: "bytes32" }], [b, mapSlot(a, slot)]));
const MARK = BigInt("0x1234567890abcdef");

/** Finds which storage slots hold balanceOf / allowance for a token by overriding a guess and reading it back. */
async function findSlots(client: PublicClient, token: Address, spender: Address): Promise<{ bal: Hex; allow: Hex } | null> {
  const probe = async (fn: "balanceOf" | "allowance", slot: Hex) => {
    const data = fn === "balanceOf" ? encodeFunctionData({ abi: erc20, functionName: "balanceOf", args: [CANARY] }) : encodeFunctionData({ abi: erc20, functionName: "allowance", args: [CANARY, spender] });
    const r = await client.call({ to: token, data, stateOverride: [{ address: token, stateDiff: [{ slot, value: toHex(MARK, { size: 32 }) }] }] }).catch(() => null);
    return !!r?.data && r.data !== "0x" && BigInt(r.data) === MARK;
  };
  let base: bigint | null = null;
  for (const b of bases()) if (await probe("balanceOf", mapSlot(CANARY, b))) { base = b; break; }
  if (base == null) return null;
  // Allowances almost always sit right after balances.
  const near: bigint[] = [];
  for (const d of [1, 2, -1, 3]) if (base + BigInt(d) >= 0n) near.push(base + BigInt(d));
  for (const a of near) {
    const slot = nestSlot(CANARY, spender, a);
    if (await probe("allowance", slot)) return { bal: mapSlot(CANARY, base), allow: slot };
  }
  return null;
}

export type CanaryResult = { name: string; ok: boolean; detail: string };

export async function runRouteCanary(client: PublicClient = evm as unknown as PublicClient): Promise<CanaryResult[]> {
  const out: CanaryResult[] = [];
  for (const p of canaryPairs()) {
    try {
      const { routeSummary, router } = await swapQuote(p.tin, p.tout, p.amount);
      const b = await swapBuild(routeSummary, CANARY, 100);
      const slots = await findSlots(client, p.tin, router);
      if (!slots) { out.push({ name: p.name, ok: true, detail: "quoted (token storage not mapped, execution not simulated)" }); continue; }
      const max = toHex(2n ** 255n, { size: 32 });
      await client.call({
        account: CANARY, to: b.to, data: b.data, value: BigInt(b.value || "0"),
        stateOverride: [
          { address: p.tin, stateDiff: [{ slot: slots.bal, value: toHex(p.amount * 2n, { size: 32 }) }, { slot: slots.allow, value: max }] },
          { address: CANARY, balance: 10n ** 20n }
        ]
      });
      const impact = Number(routeSummary.amountInUsd) > 0 ? (1 - Number(routeSummary.amountOutUsd) / Number(routeSummary.amountInUsd)) * 100 : 0;
      const venues = [...new Set(routeSummary.route.flat().map((s) => s.exchange))].slice(0, 4).join(", ");
      out.push({ name: p.name, ok: true, detail: `executes · ${impact.toFixed(2)}% cost · ${venues}` });
    } catch (e) {
      const m = String((e as Error).message);
      out.push({ name: p.name, ok: false, detail: (m.match(/reverted[^\n]{0,60}/)?.[0] ?? m).slice(0, 90) });
    }
  }
  return out;
}

const PATH = "status/routes-v1.json";
export async function saveCanary(results: CanaryResult[]) {
  if (!process.env.BLOB_READ_WRITE_TOKEN) return;
  await put(PATH, JSON.stringify({ at: Date.now(), results }), { access: "private", allowOverwrite: true, addRandomSuffix: false, contentType: "application/json" });
}
export async function readCanary(): Promise<{ at: number; results: CanaryResult[] } | null> {
  if (!process.env.BLOB_READ_WRITE_TOKEN) return null;
  try {
    const r = await get(PATH, { access: "private", useCache: false });
    if (!r || r.statusCode !== 200) return null;
    return (await new Response(r.stream).json()) as { at: number; results: CanaryResult[] };
  } catch { return null; }
}
