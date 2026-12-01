import { createPublicClient, fallback, formatUnits, http, type Address, type PublicClient } from "viem";
import { hyperEvm } from "./chains";
import { AAVE_MARKETS, BORROW_TOKENS, COLLATERAL_TOKENS, PORTFOLIO_TOKENS, dataProviderAbi, poolAbi, userReserveAbi, type LenderPosition } from "./aave";
import { LENDERS } from "./rates";
import { FELIX, borrowerOpsAbi, felixPrice, troveManagerAbi, troveNftAbi, type FelixBranch, type FelixTrove } from "./felix";

// Server-side HyperEVM nodes, in order: the private RPC (HYPEREVM_RPC_URL, server-only so its key never reaches the
// browser), the official public node, then other public nodes. The public ones rate-limit the 5-minute keeper burst,
// so they are fallbacks only. A pinned NEXT_PUBLIC_HYPEREVM_RPC (tests use a fork) is used alone.
const PINNED = !!process.env.NEXT_PUBLIC_HYPEREVM_RPC;
const NODES: (string | undefined)[] = PINNED ? [undefined] : [...(process.env.HYPEREVM_RPC_URL ? [process.env.HYPEREVM_RPC_URL] : []), undefined, "https://rpc.hypurrscan.io", "https://hyperliquid.drpc.org"];
/** Transport for keeper wallet clients: the client's own node when it has one (tests), else the same node list. */
export function sendTransport(client: { transport?: { url?: string } }, opts: { timeout?: number } = {}) {
  const url = client.transport?.url;
  if (url || PINNED) return http(url, opts);
  return fallback(NODES.map((u) => http(u, opts)));
}
export const evm = createPublicClient({ chain: hyperEvm, transport: PINNED ? http() : fallback(NODES.map((u) => http(u, { retryCount: 1 }))) });

/** `room`: for a borrow reserve with a cap, how many tokens can still be borrowed before the cap refuses new loans. */
export type ReserveStatus = { open: boolean; reason?: string; room?: number };
let memo: { at: number; map: Map<string, ReserveStatus> } | null = null;

/** Whether each lender/asset reserve can take new supply and borrows right now (not frozen, paused or disabled). */
export async function reserveStatuses(): Promise<Map<string, ReserveStatus>> {
  if (memo && Date.now() - memo.at < 5 * 60_000) return memo.map;
  const map = new Map<string, ReserveStatus>();
  const jobs: Promise<void>[] = [];
  for (const [id, m] of Object.entries(AAVE_MARKETS)) {
    const tokens = [...Object.entries(COLLATERAL_TOKENS).map(([k, t]) => [k, t, "collateral"] as const), ...Object.entries(BORROW_TOKENS).map(([k, t]) => [k, t, "borrow"] as const)];
    for (const [key, t, role] of tokens) {
      jobs.push((async () => {
        try {
          const [cfg, paused, caps, data] = await Promise.all([
            evm.readContract({ address: m.dataProvider, abi: dataProviderAbi, functionName: "getReserveConfigurationData", args: [t.address] }),
            evm.readContract({ address: m.dataProvider, abi: dataProviderAbi, functionName: "getPaused", args: [t.address] }).catch(() => false),
            evm.readContract({ address: m.dataProvider, abi: dataProviderAbi, functionName: "getReserveCaps", args: [t.address] }).catch(() => null),
            evm.readContract({ address: m.dataProvider, abi: dataProviderAbi, functionName: "getReserveData", args: [t.address] }).catch(() => null)
          ]);
          const [decimals, , , , , canCollateral, canBorrow, , active, frozen] = cfg;
          // Caps are in whole tokens; a reserve at its cap refuses new borrowing (Aave error 50) or new supply (51).
          const unit = 10n ** decimals;
          const borrowFull = !!caps && !!data && caps[0] > 0n && (data[3] + data[4]) >= (caps[0] * unit * 999n) / 1000n;
          const supplyFull = !!caps && !!data && caps[1] > 0n && data[2] >= (caps[1] * unit * 999n) / 1000n;
          const reason = !active ? "inactive" : paused ? "paused" : frozen ? "frozen" : role === "collateral" && !canCollateral ? "not collateral" : role === "borrow" && !canBorrow ? "borrowing off"
            : role === "borrow" && borrowFull ? "borrow cap reached" : role === "collateral" && supplyFull ? "supply cap reached" : undefined;
          const room = role === "borrow" && caps && data && caps[0] > 0n ? Math.max(0, Number(caps[0] * unit - data[3] - data[4]) / Number(unit)) : undefined;
          map.set(`${id}:${role}:${key}`, { open: !reason, reason, ...(room != null ? { room } : {}) });
        } catch {
          map.set(`${id}:${role}:${key}`, { open: false, reason: "not listed" });
        }
      })());
    }
  }
  await Promise.all(jobs);
  memo = { at: Date.now(), map };
  return map;
}

/** True when an Aave-style reserve is at its borrow cap, so new borrowing of `asset` there would revert (error 50). */
export async function borrowCapFull(dataProvider: Address, asset: Address, client: PublicClient = evm as PublicClient): Promise<boolean> {
  const [cfg, caps, data] = await Promise.all([
    client.readContract({ address: dataProvider, abi: dataProviderAbi, functionName: "getReserveConfigurationData", args: [asset] }),
    client.readContract({ address: dataProvider, abi: dataProviderAbi, functionName: "getReserveCaps", args: [asset] }),
    client.readContract({ address: dataProvider, abi: dataProviderAbi, functionName: "getReserveData", args: [asset] })
  ]).catch(() => [null, null, null] as const);
  if (!cfg || !caps || !data || caps[0] === 0n) return false;
  return data[3] + data[4] >= (caps[0] * 10n ** cfg[0] * 999n) / 1000n;
}

const dust = (s: string) => (/USD/.test(s) ? 0.01 : s === "BTC" || s === "ETH" ? 1e-5 : 1e-3);

/** Read a wallet's positions on every Aave-style lender in the Hyperliquid stack. */
export async function lenderPositions(user: Address): Promise<LenderPosition[]> {
  const out = await Promise.all(Object.entries(AAVE_MARKETS).map(async ([id, m]) => {
    const acct = await evm.readContract({ address: m.pool, abi: poolAbi, functionName: "getUserAccountData", args: [user] });
    const [coll, debt, avail, lt, , hf] = acct;
    if (coll === 0n && debt === 0n) return null;
    const reserves = await Promise.all(PORTFOLIO_TOKENS.map((t) =>
      evm.readContract({ address: m.dataProvider, abi: userReserveAbi, functionName: "getUserReserveData", args: [t.address, user] })
        .then((r) => ({ t, supplied: Number(formatUnits(r[0], t.decimals)), debt: Number(formatUnits(r[1] + r[2], t.decimals)), asColl: r[8] }))
        .catch(() => null)));
    const url = Object.values(LENDERS).find((l) => l.id === id)?.url ?? "";
    return {
      id, name: m.name, url,
      collateralUsd: Number(coll) / 1e8, debtUsd: Number(debt) / 1e8, availableUsd: Number(avail) / 1e8,
      liqThreshold: Number(lt) / 1e4,
      healthFactor: debt === 0n ? null : Number(formatUnits(hf, 18)),
      supplied: reserves.filter((r) => r && r.supplied > dust(r.t.symbol)).map((r) => ({ symbol: r!.t.symbol, amount: r!.supplied, collateral: r!.asColl, address: r!.t.address, decimals: r!.t.decimals })),
      borrowed: reserves.filter((r) => r && r.debt > dust(r.t.symbol)).map((r) => ({ symbol: r!.t.symbol, amount: r!.debt, address: r!.t.address, decimals: r!.t.decimals }))
    } satisfies LenderPosition;
  }).map((p) => p.catch(() => null)));
  return out.filter((x): x is LenderPosition => !!x);
}

/** A wallet's open Felix troves across the HYPE, kHYPE and BTC branches. */
export async function felixTroves(user: Address): Promise<FelixTrove[]> {
  const out: FelixTrove[] = [];
  await Promise.all((Object.entries(FELIX.branches) as [FelixBranch, (typeof FELIX.branches)[FelixBranch]][]).map(async ([branch, b]) => {
    const n = await evm.readContract({ address: b.nft, abi: troveNftAbi, functionName: "balanceOf", args: [user] }).catch(() => 0n);
    if (n === 0n) return;
    const [price, mcr] = await Promise.all([
      felixPrice(evm as never, b.price),
      evm.readContract({ address: b.bo, abi: borrowerOpsAbi, functionName: "MCR" })
    ]);
    for (let i = 0n; i < n && i < 20n; i++) {
      const id = await evm.readContract({ address: b.nft, abi: troveNftAbi, functionName: "tokenOfOwnerByIndex", args: [user, i] });
      const d = await evm.readContract({ address: b.tm, abi: troveManagerAbi, functionName: "getLatestTroveData", args: [id] });
      const coll = Number(formatUnits(d.entireColl, 18)), debt = Number(formatUnits(d.entireDebt, 18));
      const px = Number(formatUnits(price, 18)), m = Number(formatUnits(mcr, 18));
      const collUsd = coll * px;
      out.push({ branch, id: id.toString(), coll, debt, rate: Number(formatUnits(d.annualInterestRate, 18)), price: px, mcr: m, collUsd,
        healthFactor: debt > 0 ? collUsd / debt / m : Infinity, liquidationPrice: coll > 0 ? (debt * m) / coll : 0 });
    }
  }));
  return out;
}
