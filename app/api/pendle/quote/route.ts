import { NextResponse } from "next/server";
import { NATIVE, pendleMarkets, pendleQuote } from "@/lib/pendle";

const addr = (s: string | null) => (s && /^0x[0-9a-fA-F]{40}$/.test(s) ? (s as `0x${string}`) : null);

/** Proxies Pendle's router API, limited to the listed markets' PTs and their underlying (or native HYPE). */
export async function GET(req: Request) {
  const u = new URL(req.url).searchParams;
  const receiver = addr(u.get("receiver")), tokenIn = addr(u.get("tokenIn")), tokenOut = addr(u.get("tokenOut"));
  const amountIn = u.get("amountIn") ?? "";
  const slippage = Math.min(0.03, Math.max(0.001, Number(u.get("slippage") ?? 0.005)));
  if (!receiver || !tokenIn || !tokenOut || !/^[0-9]{1,40}$/.test(amountIn) || amountIn === "0") return NextResponse.json({ error: "Bad request" }, { status: 400 });
  const ms = await pendleMarkets().catch(() => []);
  const allowed = new Set([NATIVE, ...ms.flatMap((m) => [m.pt, m.underlying])].map((a) => a.toLowerCase()));
  if (!allowed.has(tokenIn.toLowerCase()) || !allowed.has(tokenOut.toLowerCase())) return NextResponse.json({ error: "Token not supported" }, { status: 400 });
  try {
    return NextResponse.json(await pendleQuote({ receiver, tokenIn, amountIn, tokenOut, slippage }), { headers: { "cache-control": "no-store" } });
  } catch (e) {
    return NextResponse.json({ error: String((e as Error).message ?? e).slice(0, 200) }, { status: 502 });
  }
}
