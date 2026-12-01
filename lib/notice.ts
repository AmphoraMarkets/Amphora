import { get, put, del } from "@vercel/blob";
import { pauseState } from "./killSwitch";

/**
 * A short announcement set by the team (maintenance, an incident, a heads-up). Shown on /status and as a thin
 * banner across the site and app. When the keepers are paused and no announcement is set, that pause is shown.
 */
export type Notice = { id: string; text: string; level: "info" | "warn" | "down"; link?: string; until?: number; at: number; auto?: boolean };
const PATH = "status/notice.json";
const hasBlob = () => !!process.env.BLOB_READ_WRITE_TOKEN;

async function stored(): Promise<Notice | null> {
  if (!hasBlob()) return null;
  try {
    const r = await get(PATH, { access: "private", useCache: false });
    return r && r.statusCode === 200 ? ((await new Response(r.stream).json()) as Notice) : null;
  } catch { return null; }
}

/** The announcement to show right now, if any. */
export async function currentNotice(): Promise<Notice | null> {
  const n = await stored();
  if (n && (!n.until || n.until > Date.now())) return n;
  const p = await pauseState().catch(() => null);
  // Technical reasons (env switches) stay off the public banner.
  const why = p?.reason && !/KEEPERS_PAUSED|env/i.test(p.reason) ? `: ${p.reason}` : "";
  if (p?.paused) return { id: `pause-${p.reason ?? ""}`, text: `Automations are paused${why}. Your loans and funds are untouched; guards resume when this clears.`, level: "warn", link: "/status", at: Date.now(), auto: true };
  return null;
}

export async function setNotice(n: Omit<Notice, "id" | "at">) {
  if (!hasBlob()) throw new Error("Storage not configured");
  const full: Notice = { ...n, id: Date.now().toString(36), at: Date.now() };
  await put(PATH, JSON.stringify(full), { access: "private", allowOverwrite: true, addRandomSuffix: false, contentType: "application/json" });
  return full;
}

export async function clearNotice() {
  if (hasBlob()) await del(PATH).catch(() => {});
}
