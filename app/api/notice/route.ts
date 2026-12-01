import { currentNotice } from "@/lib/notice";

export const dynamic = "force-dynamic";

/** The current site announcement (or null). Cached for a minute at the edge. */
export async function GET() {
  return Response.json({ notice: await currentNotice() }, { headers: { "cache-control": "public, s-maxage=60, stale-while-revalidate=120" } });
}
