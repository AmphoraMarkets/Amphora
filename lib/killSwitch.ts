import { get, put } from "@vercel/blob";

/**
 * Emergency stop for every keeper. Flip it from /api/admin/keepers (or set KEEPERS_PAUSED=1 in Vercel): the scheduled
 * jobs keep running their checks and alerts but send no transaction until it is turned back on. No redeploy needed.
 */
export type Pause = { paused: boolean; reason?: string; at?: number };
const PATH = "keepers/pause.json";

export async function pauseState(): Promise<Pause> {
  if (process.env.KEEPERS_PAUSED === "1") return { paused: true, reason: "KEEPERS_PAUSED=1 in the environment" };
  if (!process.env.BLOB_READ_WRITE_TOKEN) return { paused: false };
  try { const r = await get(PATH, { access: "private", useCache: false }); return r && r.statusCode === 200 ? ((await new Response(r.stream).json()) as Pause) : { paused: false }; } catch { return { paused: false }; }
}
export const setPause = (p: Pause) => put(PATH, JSON.stringify({ ...p, at: Date.now() }), { access: "private", allowOverwrite: true, addRandomSuffix: false, contentType: "application/json" });
