import { GET as inner } from "@/app/api/net/route";

/** Public v1 path; same data as /api/net?user=… */
export async function GET(req: Request, ctx: { params: Promise<{ address: string }> }) {
  const { address } = await ctx.params;
  const u = new URL(req.url);
  return inner(new Request(`${u.origin}/api/net?user=${encodeURIComponent(address)}`));
}
