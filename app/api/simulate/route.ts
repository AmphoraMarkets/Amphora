import { NextResponse } from "next/server";
import { createPublicClient, formatUnits, http, type Address, type Hex } from "viem";

/**
 * Dry-runs one HyperEVM transaction (eth_simulateV1) and returns the sender's token balance changes, so the app can
 * show "you send / you get" before the wallet opens and stop a transaction that would revert.
 */
const sim = createPublicClient({ transport: http(process.env.HYPEREVM_SIM_RPC || "https://hyperliquid.drpc.org", { timeout: 8000 }) });
const ok = (s: unknown): s is string => typeof s === "string";

export async function POST(req: Request) {
  let b: { from?: unknown; to?: unknown; data?: unknown; value?: unknown };
  try { b = await req.json(); } catch { return NextResponse.json({ error: "Bad request" }, { status: 400 }); }
  if (!ok(b.from) || !/^0x[0-9a-fA-F]{40}$/.test(b.from) || !ok(b.to) || !/^0x[0-9a-fA-F]{40}$/.test(b.to) || !ok(b.data) || !/^0x[0-9a-fA-F]*$/.test(b.data) || b.data.length > 200_000)
    return NextResponse.json({ error: "Bad request" }, { status: 400 });
  const value = ok(b.value) && /^[0-9]{1,40}$/.test(b.value) ? BigInt(b.value) : 0n;
  try {
    const r = await sim.simulateCalls({ account: b.from as Address, calls: [{ to: b.to as Address, data: b.data as Hex, value }], traceAssetChanges: true });
    const call = r.results[0];
    if (call.status !== "success") {
      const e = call.error as { cause?: { reason?: string; data?: { errorName?: string } }; shortMessage?: string } | undefined;
      const reason = e?.cause?.reason ?? (e?.cause?.data?.errorName && e.cause.data.errorName !== "Error" ? e.cause.data.errorName : undefined) ?? "the contract would revert";
      return NextResponse.json({ ok: false, error: String(reason).split("\n")[0].slice(0, 160) });
    }
    const changes = (r.assetChanges ?? [])
      .filter((c) => c.value.diff !== 0n)
      .map((c) => ({ symbol: c.token.address.toLowerCase() === "0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee" ? "HYPE" : c.token.symbol ?? "token", amount: Number(formatUnits(c.value.diff, c.token.decimals ?? 18)) }));
    return NextResponse.json({ ok: true, changes }, { headers: { "cache-control": "no-store" } });
  } catch {
    // The simulator being down must never block a real transaction.
    return NextResponse.json({ ok: null });
  }
}
