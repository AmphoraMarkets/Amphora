import { NextResponse } from "next/server";
import { sandboxAave, sandboxFelix, sandboxMorpho, sandboxOptions } from "@/lib/sandbox";
import type { FelixBranch } from "@/lib/felix";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Risk sandbox. No `kind`: what can be tested. kind=aave&lender=hyperlend|hypurrfi&asset=0x…&value=0.70,
 * kind=felix&branch=HYPE&value=1.2 (MCR), kind=morpho&market=0x…&value=0.7 (LLTV); optional shock=0.2.
 */
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const kind = q.get("kind");
  const value = Number(q.get("value")), shock = Math.min(0.9, Math.max(0.01, Number(q.get("shock")) || 0.2));
  try {
    if (!kind) return NextResponse.json(await sandboxOptions(), { headers: { "cache-control": "public, s-maxage=600" } });
    if (kind === "aave") {
      const lender = q.get("lender"), asset = q.get("asset") ?? "";
      if ((lender !== "hyperlend" && lender !== "hypurrfi") || !/^0x[0-9a-fA-F]{40}$/.test(asset) || !(value > 0.1 && value < 0.98)) return NextResponse.json({ error: "Bad parameters" }, { status: 400 });
      return NextResponse.json(await sandboxAave(lender, asset as `0x${string}`, value, shock));
    }
    if (kind === "felix") {
      const b = q.get("branch") as FelixBranch;
      if (!["HYPE", "BTC", "kHYPE"].includes(b) || !(value > 1 && value < 3)) return NextResponse.json({ error: "Bad parameters" }, { status: 400 });
      return NextResponse.json(await sandboxFelix(b, value, shock));
    }
    if (kind === "morpho") {
      const m = q.get("market") ?? "";
      if (!/^0x[0-9a-fA-F]{64}$/.test(m) || !(value > 0.1 && value < 0.98)) return NextResponse.json({ error: "Bad parameters" }, { status: 400 });
      return NextResponse.json(await sandboxMorpho(m, value, shock));
    }
    return NextResponse.json({ error: "Unknown kind" }, { status: 400 });
  } catch (e) {
    return NextResponse.json({ error: String((e as Error).message).slice(0, 160) }, { status: 400 });
  }
}
