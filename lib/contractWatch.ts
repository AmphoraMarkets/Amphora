import { get, put } from "@vercel/blob";
import { parseAbi, type Address } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { evm } from "./onchain";

/**
 * Watches the roles on every Amphora contract (owner, pending owner, keeper, beneficiary, paused). Each value is
 * compared with what it should be: EXPECTED_OWNER / the keeper key's address when those are set, otherwise the value
 * first seen (stored as a baseline). Any change shows as "down" on /status, which alerts subscribers.
 * After an intended change (new keeper key, new owner), re-baseline with the admin API: {"acceptRoles": true}.
 */
const ROLE_ABI = parseAbi([
  "function owner() view returns (address)", "function pendingOwner() view returns (address)",
  "function keeper() view returns (address)", "function beneficiary() view returns (address)", "function paused() view returns (bool)"
]);
const ROLES = ["owner", "pendingOwner", "keeper", "beneficiary", "paused"] as const;
const BASE = "watch/roles-v1.json";
type Roles = Partial<Record<(typeof ROLES)[number], string>>;

export function watchedContracts(): { name: string; address: Address }[] {
  const all: [string, string | undefined][] = [
    ["Auto-protect", process.env.NEXT_PUBLIC_PROTECTOR], ["Stop orders", process.env.NEXT_PUBLIC_STOPS], ["Refinancer", process.env.NEXT_PUBLIC_REFINANCER],
    ["Migrator", process.env.NEXT_PUBLIC_MIGRATOR], ["HyperLend / HypurrFi guard", process.env.NEXT_PUBLIC_AAVE_GUARD], ["Felix guard", process.env.NEXT_PUBLIC_FELIX_GUARD],
    ["Auto-refinance across lenders", process.env.NEXT_PUBLIC_AUTO_REFI], ["Auto-yield", process.env.NEXT_PUBLIC_AUTO_YIELD], ["Rate orders", process.env.NEXT_PUBLIC_RATE_ORDER],
    ["Soft liquidation", process.env.PRE_LIQUIDATOR], ["Liquidator", process.env.LIQUIDATOR], ["Interest to HYPE", process.env.NEXT_PUBLIC_YIELD_TO_HYPE], ["Amphora USDC vault", process.env.NEXT_PUBLIC_AMPHORA_VAULT]
  ];
  return all.filter(([, a]) => a && /^0x[0-9a-fA-F]{40}$/.test(a)).map(([name, a]) => ({ name, address: a as Address }));
}

async function readBase(): Promise<Record<string, Roles>> {
  if (!process.env.BLOB_READ_WRITE_TOKEN) return {};
  try { const r = await get(BASE, { access: "private", useCache: false }); return r && r.statusCode === 200 ? ((await new Response(r.stream).json()) as Record<string, Roles>) : {}; } catch { return {}; }
}
const writeBase = (b: Record<string, Roles>) => put(BASE, JSON.stringify(b), { access: "private", allowOverwrite: true, addRandomSuffix: false, contentType: "application/json" });

export async function readRoles(): Promise<{ name: string; address: Address; roles: Roles }[]> {
  const list = watchedContracts();
  if (!list.length) return [];
  const res = await evm.multicall({ allowFailure: true, contracts: list.flatMap((c) => ROLES.map((fn) => ({ address: c.address, abi: ROLE_ABI, functionName: fn }) as const)) });
  return list.map((c, i) => {
    const roles: Roles = {};
    ROLES.forEach((fn, j) => { const r = res[i * ROLES.length + j]; if (r.status === "success") roles[fn] = String(r.result).toLowerCase(); });
    return { ...c, roles };
  });
}

export type RoleCheck = { name: string; address: Address; ok: boolean; detail: string };
const short = (a?: string) => (a && a.startsWith("0x") ? `${a.slice(0, 6)}…${a.slice(-4)}` : String(a));

export async function checkRoles(): Promise<RoleCheck[]> {
  const now = await readRoles();
  if (!now.length) return [];
  const base = await readBase();
  const expOwner = process.env.EXPECTED_OWNER?.toLowerCase();
  let expKeeper: string | undefined;
  try { expKeeper = process.env.KEEPER_PRIVATE_KEY ? privateKeyToAccount(process.env.KEEPER_PRIVATE_KEY as `0x${string}`).address.toLowerCase() : undefined; } catch { expKeeper = undefined; }
  let dirty = false;
  const out = now.map((c) => {
    const k = c.address.toLowerCase();
    if (!base[k]) { base[k] = c.roles; dirty = true; }
    const problems: string[] = [];
    for (const fn of ROLES) {
      const v = c.roles[fn];
      if (v === undefined) continue;
      if (fn === "owner" && expOwner && v !== expOwner) problems.push(`owner is ${short(v)}, expected ${short(expOwner)}`);
      else if (fn === "keeper" && expKeeper && v !== expKeeper) problems.push(`keeper is ${short(v)}, expected ${short(expKeeper)}`);
      else if (fn === "pendingOwner" && v !== "0x0000000000000000000000000000000000000000") problems.push(`ownership transfer pending to ${short(v)}`);
      else if (base[k][fn] !== undefined && base[k][fn] !== v) problems.push(`${fn} changed ${short(base[k][fn])} → ${short(v)}`);
    }
    return { name: c.name, address: c.address, ok: !problems.length, detail: problems.length ? problems.join("; ") : `owner ${short(c.roles.owner)}${c.roles.keeper ? ` · keeper ${short(c.roles.keeper)}` : ""}` };
  });
  if (dirty) await writeBase(base).catch(() => {});
  return out;
}

/** After an intended change: store the current roles as the new baseline. */
export async function acceptRoles() {
  const now = await readRoles();
  const base: Record<string, Roles> = {};
  for (const c of now) base[c.address.toLowerCase()] = c.roles;
  await writeBase(base);
  return now.length;
}
