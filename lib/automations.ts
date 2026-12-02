import { formatUnits, keccak256, encodeAbiParameters, type Address, type Hex } from "viem";
import { evm } from "./onchain";
import { AAVE_GUARD as AAVE_GUARD_ENV, AAVE_MARKETS, BORROW_TOKENS, COLLATERAL_TOKENS, aaveGuardAbi } from "./aave";
import { YIELD_TO_HYPE, yieldToHypeAbi } from "./yieldToHypeAbi";
import { AUTO_REFI, AUTO_YIELD, PROTECTOR, RATE_ORDER, REFINANCER, STOPS, autoRefiAbi, autoYieldAbi, protectorAbi, rateOrderAbi, refinancerAbi, stopsAbi } from "./morpho";
import { FELIX, FELIX_GUARD, felixGuardAbi } from "./felix";
import { readFelixGuards } from "./felixGuard";
import { morphoMarkets, morphoVaults } from "./morphoApi";

/**
 * Every automation a wallet has switched on, read from the chain, each with the one call that switches it off.
 * `off.sig` is the function signature so the browser can build the call without bundling every ABI.
 */
export type OffCall = { address: Address; sig: string; fn: string; args: (string | boolean | string[])[] };
export type Automation = { id: string; kind: string; title: string; detail: string; off: OffCall[] };

const pct = (bps: number | bigint) => `${(Number(bps) / 100).toFixed(Number(bps) % 100 ? 2 : 0)}%`;
const wad = (x: bigint) => Number(formatUnits(x, 18)).toFixed(2);
const usd8 = (x: bigint) => `$${Number(formatUnits(x, 8)).toLocaleString("en-US", { maximumFractionDigits: 2 })}`;
const ago = (s: number) => (s < 86400 ? `${Math.round(s / 3600)} h` : `${Math.round(s / 86400)} d`);

export async function automationsOf(user: Address, opts: { aaveGuard?: Address } = {}): Promise<Automation[]> {
  const AAVE_GUARD = opts.aaveGuard ?? AAVE_GUARD_ENV;
  const out: Automation[] = [];
  const jobs: Promise<void>[] = [];
  const markets = PROTECTOR || STOPS || REFINANCER ? await morphoMarkets().catch(() => []) : [];
  const name = (id: string) => { const m = markets.find((x) => x.id.toLowerCase() === id.toLowerCase()); return m ? `Morpho ${m.collateral.symbol}/${m.loan.symbol} (${(m.lltv * 100).toFixed(1)}%)` : `Morpho market ${id.slice(0, 10)}…`; };

  // HyperLend / HypurrFi guards: every market × collateral × debt pair.
  if (AAVE_GUARD) jobs.push((async () => {
    const pairs = Object.entries(AAVE_MARKETS).flatMap(([lid, m]) => Object.values(COLLATERAL_TOKENS).flatMap((c) => Object.values(BORROW_TOKENS).map((d) => ({ lid, m, c, d, k: keccak256(encodeAbiParameters([{ type: "address" }, { type: "address" }, { type: "address" }], [m.pool, c.address, d.address])) }))));
    const res = await evm.multicall({ allowFailure: true, contracts: pairs.map((p) => ({ address: AAVE_GUARD as Address, abi: aaveGuardAbi, functionName: "guards", args: [user, p.k] }) as const) });
    pairs.forEach((p, i) => {
      const r = res[i]; if (r.status !== "success") return;
      const [trig, targ, stop, take, slip, active] = r.result as readonly [bigint, bigint, bigint, bigint, number, boolean];
      if (!active) return;
      const parts = [trig ? `protect at health ${wad(trig)} → ${wad(targ)}` : "", stop ? `stop at ${usd8(stop)}` : "", take ? `take profit at ${usd8(take)}` : "", `slippage ${pct(slip)}`].filter(Boolean);
      out.push({ id: `aave:${p.k}`, kind: "Loan guard", title: `${p.m.name} ${p.c.symbol}/${p.d.symbol}`, detail: parts.join(" · "), off: [{ address: AAVE_GUARD as Address, sig: "function cancel(bytes32 k)", fn: "cancel", args: [p.k] }] });
    });
  })());

  // Felix guards: troves registered with the keeper.
  if (FELIX_GUARD) jobs.push((async () => {
    const mine = (await readFelixGuards()).filter((x) => x.owner.toLowerCase() === user.toLowerCase());
    const res = await evm.multicall({ allowFailure: true, contracts: mine.map((x) => ({ address: FELIX_GUARD as Address, abi: felixGuardAbi, functionName: "guards", args: [FELIX.branches[x.branch].collIndex, BigInt(x.troveId)] }) as const) });
    mine.forEach((x, i) => {
      const r = res[i]; if (r.status !== "success") return;
      const [, trig, targ, stop, take, slip, active] = r.result as readonly [Address, bigint, bigint, bigint, bigint, number, boolean];
      if (!active) return;
      const parts = [trig ? `protect at ratio ${wad(trig)} → ${wad(targ)}` : "", stop ? `stop at $${wad(stop)}` : "", take ? `take profit at $${wad(take)}` : "", `slippage ${pct(slip)}`].filter(Boolean);
      out.push({ id: `felix:${x.branch}:${x.troveId}`, kind: "Loan guard", title: `Felix ${x.branch} trove #${x.troveId.slice(0, 8)}`, detail: parts.join(" · "), off: [{ address: FELIX_GUARD as Address, sig: "function cancelGuard(uint256 branch, uint256 troveId)", fn: "cancelGuard", args: [String(FELIX.branches[x.branch].collIndex), x.troveId] }] });
    });
  })());

  // Morpho auto-protect and stop orders: every market.
  for (const [addr, abi, fn, kind] of [[PROTECTOR, protectorAbi, "configs", "Auto-protect"], [STOPS, stopsAbi, "orders", "Stop order"]] as const) {
    if (!addr || !markets.length) continue;
    jobs.push((async () => {
      const res = await evm.multicall({ allowFailure: true, contracts: markets.map((m) => ({ address: addr as Address, abi, functionName: fn, args: [user, m.id as Hex] }) as never) });
      markets.forEach((m, i) => {
        const r = res[i] as { status: string; result?: readonly (bigint | number | boolean)[] };
        if (r.status !== "success" || !r.result?.[3]) return;
        const v = r.result;
        const detail = kind === "Auto-protect" ? `deleverage at LTV ${pct(v[0] as number)} → ${pct(v[1] as number)} · slippage ${pct(v[2] as number)}` : [v[0] ? "stop price set" : "", v[1] ? "take-profit price set" : "", `slippage ${pct(v[2] as number)}`].filter(Boolean).join(" · ");
        out.push({ id: `${kind}:${m.id}`, kind, title: name(m.id), detail, off: [{ address: addr as Address, sig: "function cancel(bytes32 market)", fn: "cancel", args: [m.id] }] });
      });
    })());
  }

  // Morpho → Morpho auto-refinance.
  if (REFINANCER) jobs.push((async () => {
    const [rule, ids] = await Promise.all([evm.readContract({ address: REFINANCER as Address, abi: refinancerAbi, functionName: "rules", args: [user] }), evm.readContract({ address: REFINANCER as Address, abi: refinancerAbi, functionName: "marketsOf", args: [user] })]);
    if (!rule[2]) return;
    out.push({ id: "refinancer", kind: "Auto-refinance", title: "Between your approved Morpho markets", detail: `when ${pct(rule[0])} cheaper · max LTV ${pct(rule[1])} · ${ids.length} markets`, off: [{ address: REFINANCER as Address, sig: "function cancel()", fn: "cancel", args: [] }] });
  })());

  // Cross-lender auto-refinance.
  if (AUTO_REFI) jobs.push((async () => {
    const c = await evm.readContract({ address: AUTO_REFI as Address, abi: autoRefiAbi, functionName: "cfg", args: [user] });
    if (!c[3]) return;
    out.push({ id: "autoRefi", kind: "Auto-refinance", title: "Across HyperLend, HypurrFi and Morpho", detail: `when ${(Number(c[0]) / 100).toFixed(2)} points cheaper · at most every ${ago(Number(c[1]))}`, off: [{ address: AUTO_REFI as Address, sig: "function configure(uint16 minSavingBps, uint64 cooldown, bool active)", fn: "configure", args: [String(c[0]), String(c[1]), false] }] });
  })());

  // Auto-yield and auto-repay.
  if (AUTO_YIELD) jobs.push((async () => {
    const [y, rc, vaults] = await Promise.all([
      evm.readContract({ address: AUTO_YIELD as Address, abi: autoYieldAbi, functionName: "yieldCfg", args: [user] }),
      evm.readContract({ address: AUTO_YIELD as Address, abi: autoYieldAbi, functionName: "repayCfg", args: [user] }),
      morphoVaults().catch(() => [])
    ]);
    if (Number(y[0]) > 0 && vaults.length) {
      const res = await evm.multicall({ allowFailure: true, contracts: vaults.map((v) => ({ address: AUTO_YIELD as Address, abi: autoYieldAbi, functionName: "allowedVault", args: [user, v.address] }) as const) });
      const listed = vaults.filter((_, i) => res[i].status === "success" && res[i].result);
      if (listed.length) out.push({ id: "autoYield", kind: "Auto-yield", title: `Between ${listed.length} vaults you listed`, detail: `${listed.map((v) => v.name).slice(0, 3).join(", ")}${listed.length > 3 ? "…" : ""} · at most every ${ago(Number(y[0]))}`, off: [{ address: AUTO_YIELD as Address, sig: "function setVaults(address[] vaults, bool allowed, uint64 cooldown)", fn: "setVaults", args: [listed.map((v) => v.address), false, String(y[0])] }] });
    }
    if (Number(rc[5]) !== 0) out.push({ id: "autoRepay", kind: "Auto-repay", title: "Vault yield pays down your loan", detail: `from ${vaults.find((v) => v.address.toLowerCase() === rc[0].toLowerCase())?.name ?? rc[0].slice(0, 10)} · every ${ago(Number(rc[3]))}`, off: [{ address: AUTO_YIELD as Address, sig: "function cancelRepay()", fn: "cancelRepay", args: [] }] });
  })());

  // Interest to HYPE.
  if (YIELD_TO_HYPE) jobs.push((async () => {
    const p = await evm.readContract({ address: YIELD_TO_HYPE as Address, abi: yieldToHypeAbi, functionName: "plans", args: [user] });
    if (p[0] === "0x0000000000000000000000000000000000000000") return;
    const days = Math.round(Number(p[3]) / 86_400);
    out.push({ id: "yieldToHype", kind: "Interest to HYPE", title: "Vault interest is swapped to HYPE", detail: `deposit kept at ${(Number(p[1]) / 1e6).toFixed(2)} · every ${days} ${days === 1 ? "day" : "days"}`, off: [{ address: YIELD_TO_HYPE as Address, sig: "function cancel()", fn: "cancel", args: [] }] });
  })());

  // Open rate orders (newest 500).
  if (RATE_ORDER) jobs.push((async () => {
    const n = Number(await evm.readContract({ address: RATE_ORDER as Address, abi: rateOrderAbi, functionName: "count" }));
    const ids = Array.from({ length: Math.min(n, 500) }, (_, i) => n - 1 - i);
    const res = await evm.multicall({ allowFailure: true, contracts: ids.map((i) => ({ address: RATE_ORDER as Address, abi: rateOrderAbi, functionName: "orders", args: [BigInt(i)] }) as const) });
    ids.forEach((i, k) => {
      const r = res[k]; if (r.status !== "success") return;
      const [u, , open, expiry, , , , , , maxRate] = r.result as readonly [Address, boolean, boolean, bigint, Address, Address, Address, bigint, bigint, bigint];
      if (!open || u.toLowerCase() !== user.toLowerCase()) return;
      out.push({ id: `order:${i}`, kind: "Rate order", title: `Borrow order #${i}`, detail: `fills at or under ${(Number(maxRate) / 1e16).toFixed(2)}% APR · until ${new Date(Number(expiry) * 1000).toISOString().slice(0, 10)}`, off: [{ address: RATE_ORDER as Address, sig: "function cancel(uint256 id)", fn: "cancel", args: [String(i)] }] });
    });
  })());

  await Promise.all(jobs.map((j) => j.catch(() => {})));
  return out;
}
