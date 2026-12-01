import { readHealth } from "@/lib/healthHistory";

export const dynamic = "force-dynamic";

/** A wallet's hourly health-factor history per loan (last 30 days). Public on-chain data, recorded by Amphora. */
export async function GET(req: Request) {
  const user = new URL(req.url).searchParams.get("user") ?? "";
  if (!/^0x[0-9a-fA-F]{40}$/.test(user)) return Response.json({ error: "Bad address" }, { status: 400 });
  return Response.json({ points: await readHealth(user) }, { headers: { "cache-control": "private, max-age=300" } });
}
