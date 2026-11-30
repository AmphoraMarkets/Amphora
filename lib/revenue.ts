import { get, put } from "@vercel/blob";
import { formatEther, parseAbi, type Address, type Hex, type PublicClient, type TransactionReceipt } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { evm } from "./onchain";
import { AMPHORA_VAULT } from "./curator";

/**
 * Amphora's revenue, in the open: every keeper transaction that earns (liquidations, soft liquidations) is written to a
 * ledger with what it earned and the gas it cost; the vault's performance fee is read live from the fee recipient's
 * shares. Shown publicly on /revenue.
 */
export type Entry = { t: number; kind: "liquidation" | "soft-liquidation"; tx: Hex; market: string; earnedUsd: number; gasHype: number; token: string; amount: number };
const PATH = "revenue/ledger-v1.json";

export async function readLedger(): Promise<Entry[]> {
  if (!process.env.BLOB_READ_WRITE_TOKEN) return [];
  try { const r = await get(PATH, { access: "private", useCache: false }); return r && r.statusCode === 200 ? ((await new Response(r.stream).json()) as Entry[]) : []; } catch { return []; }
}

/** Appends one earning keeper transaction (called by the keepers after a successful run). */
export async function recordEarning(e: Omit<Entry, "t" | "gasHype">, rc: TransactionReceipt) {
  if (!process.env.BLOB_READ_WRITE_TOKEN) return;
  try {
    const gasHype = Number(formatEther(rc.gasUsed * (rc.effectiveGasPrice ?? 0n)));
    const l = await readLedger();
    if (l.some((x) => x.tx === e.tx)) return;
    await put(PATH, JSON.stringify([...l, { ...e, t: Date.now(), gasHype }].slice(-5000)), { access: "private", allowOverwrite: true, addRandomSuffix: false, contentType: "application/json" });
  } catch { /* the transaction already happened; the ledger is best effort */ }
}

const vaultAbi = parseAbi(["function feeRecipient() view returns (address)", "function fee() view returns (uint96)", "function balanceOf(address) view returns (uint256)", "function convertToAssets(uint256) view returns (uint256)", "function totalAssets() view returns (uint256)"]);

export type Revenue = {
  ledger: Entry[];
  totals: { earnedUsd: number; gasHype: number; byKind: Record<string, { count: number; earnedUsd: number }>; last30Usd: number };
  vault: { address: string; feePct: number; accruedUsd: number; tvlUsd: number } | null;
  keeper: { address: string; balanceHype: number } | null;
  live: { liquidator: boolean; softLiquidator: boolean; vault: boolean };
};

export async function revenue(client: PublicClient = evm as unknown as PublicClient): Promise<Revenue> {
  const ledger = await readLedger();
  const now = Date.now();
  const byKind: Revenue["totals"]["byKind"] = {};
  for (const e of ledger) { const k = (byKind[e.kind] ??= { count: 0, earnedUsd: 0 }); k.count++; k.earnedUsd += e.earnedUsd; }
  let vault: Revenue["vault"] = null;
  if (AMPHORA_VAULT) {
    try {
      const [rec, fee, total] = await Promise.all([
        client.readContract({ address: AMPHORA_VAULT, abi: vaultAbi, functionName: "feeRecipient" }),
        client.readContract({ address: AMPHORA_VAULT, abi: vaultAbi, functionName: "fee" }),
        client.readContract({ address: AMPHORA_VAULT, abi: vaultAbi, functionName: "totalAssets" })
      ]);
      const shares = await client.readContract({ address: AMPHORA_VAULT, abi: vaultAbi, functionName: "balanceOf", args: [rec] });
      const assets = shares ? await client.readContract({ address: AMPHORA_VAULT, abi: vaultAbi, functionName: "convertToAssets", args: [shares] }) : 0n;
      vault = { address: AMPHORA_VAULT, feePct: Number(fee) / 1e16, accruedUsd: Number(assets) / 1e6, tvlUsd: Number(total) / 1e6 };
    } catch { /* not readable yet */ }
  }
  let keeper: Revenue["keeper"] = null;
  const key = process.env.KEEPER_PRIVATE_KEY as Hex | undefined;
  if (key) { try { const a = privateKeyToAccount(key).address as Address; keeper = { address: a, balanceHype: Number(formatEther(await client.getBalance({ address: a }))) }; } catch { /* ignore */ } }
  return {
    ledger: [...ledger].reverse().slice(0, 200),
    totals: { earnedUsd: ledger.reduce((a, e) => a + e.earnedUsd, 0), gasHype: ledger.reduce((a, e) => a + e.gasHype, 0), byKind, last30Usd: ledger.filter((e) => now - e.t < 30 * 86_400_000).reduce((a, e) => a + e.earnedUsd, 0) },
    vault, keeper,
    live: { liquidator: !!process.env.LIQUIDATOR, softLiquidator: !!process.env.PRE_LIQUIDATOR, vault: !!AMPHORA_VAULT }
  };
}
