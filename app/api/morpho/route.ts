import { NextResponse } from "next/server";
import { morphoMarkets, morphoPositions, morphoVaults, vaultPositions } from "@/lib/morphoApi";

/** Morpho on HyperEVM: markets and vaults (public), plus a wallet's positions when ?user= is given. */
export async function GET(req: Request) {
  const user = new URL(req.url).searchParams.get("user");
  try {
    if (user) {
      if (!/^0x[0-9a-fA-F]{40}$/.test(user)) return NextResponse.json({ error: "Bad address" }, { status: 400 });
      const [loans, vaults] = await Promise.all([morphoPositions(user as `0x${string}`), vaultPositions(user as `0x${string}`)]);
      return NextResponse.json({ loans, vaults }, { headers: { "cache-control": "private, max-age=10" } });
    }
    const [markets, vaults] = await Promise.all([morphoMarkets(), morphoVaults()]);
    return NextResponse.json({ markets, vaults }, { headers: { "cache-control": "public, s-maxage=300" } });
  } catch (e) {
    return NextResponse.json({ error: String(e).slice(0, 200) }, { status: 502 });
  }
}
