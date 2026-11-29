import { NextResponse } from "next/server";
import { createPublicClient, formatUnits, http, type Address, type Hex } from "viem";

/**
 * Dry-runs one HyperEVM transaction, or a bundle of them in order (eth_simulateV1), and returns the sender's token balance changes, so the app can
 * show "you send / you get" before the wallet opens and stop a transaction that would revert.
 */
const sim = createPublicClient({ transport: http(process.env.HYPEREVM_SIM_RPC || "https://hyperliquid.drpc.org", { timeout: 8000 }) });
const ok = (s: unknown): s is string => typeof s === "string";

const addr = (s: unknown): s is string => ok(s) && /^0x[0-9a-fA-F]{40}$/.test(s);
const hex = (s: unknown): s is string => ok(s) && /^0x[0-9a-fA-F]*$/.test(s) && s.length <= 200_000;
const val = (v: unknown) => (ok(v) && /^[0-9]{1,40}$/.test(v) ? BigInt(v) : 0n);

/** Body: `{ from, to, data, value }` for one transaction, or `{ from, calls: [{ to, data, value }] }` (up to 8) for a bundle. */
export async function POST(req: Request) {
  let b: { from?: unknown; to?: unknown; data?: unknown; value?: unknown; calls?: unknown };
  try { b = await req.json(); } catch { return NextResponse.json({ error: "Bad request" }, { status: 400 }); }
  const raw = Array.isArray(b.calls) ? (b.calls as { to?: unknown; data?: unknown; value?: unknown }[]) : [{ to: b.to, data: b.data, value: b.value }];
  if (!addr(b.from) || raw.length === 0 || raw.length > 8 || !raw.every((c) => addr(c?.to) && hex(c?.data)))
    return NextResponse.json({ error: "Bad request" }, { status: 400 });
  const calls = raw.map((c) => ({ to: c.to as Address, data: c.data as Hex, value: val(c.value) }));
  try {
    const r = await sim.simulateCalls({ account: b.from as Address, calls, traceAssetChanges: true });
    const bad = r.results.findIndex((c) => c.status !== "success");
    if (bad >= 0) {
      const e = r.results[bad].error as { cause?: { reason?: string; data?: { errorName?: string } }; shortMessage?: string } | undefined;
      const reason = e?.cause?.reason ?? (e?.cause?.data?.errorName && e.cause.data.errorName !== "Error" ? e.cause.data.errorName : undefined) ?? "the contract would revert";
      const where = calls.length > 1 ? `step ${bad + 1}: ` : "";
      return NextResponse.json({ ok: false, error: (where + String(reason).split("\n")[0]).slice(0, 160) });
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
