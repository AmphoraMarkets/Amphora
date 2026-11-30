import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { get, put } from "@vercel/blob";

/**
 * Free developer API keys. A key is self-checking: `amk_<id>_<sig>` where sig is an HMAC of the id with a server
 * secret, so the rate limiter can verify it without a database. Revoked ids are kept in Blob (re-read every 5
 * minutes per instance). Usage is counted per key, endpoint and day, in memory, and flushed to Blob in batches.
 */
const secret = () => process.env.API_KEY_SECRET || process.env.CRON_SECRET || "";
const sig = (id: string) => createHmac("sha256", secret()).update(`amk:${id}`).digest("base64url").slice(0, 22);
export const KEY_MULTIPLIER = 5;

export function makeKey() {
  const id = randomBytes(6).toString("base64url").replace(/[-_]/g, "x");
  return { id, key: `amk_${id}_${sig(id)}` };
}

/** The key's id when the key is genuine, else null (no storage lookup). */
export function keyId(key: string | null | undefined): string | null {
  if (!key || !secret()) return null;
  const m = /^amk_([A-Za-z0-9]{8})_([A-Za-z0-9_-]{22})$/.exec(key.trim());
  if (!m) return null;
  const a = Buffer.from(m[2]), b = Buffer.from(sig(m[1]));
  return a.length === b.length && timingSafeEqual(a, b) ? m[1] : null;
}
export const keyFrom = (h: Headers) => h.get("x-api-key") ?? (h.get("authorization")?.match(/^Bearer\s+(amk_\S+)/)?.[1] ?? null);

// ---- registry (labels, revocations) ------------------------------------------------------------------------------
type Meta = { id: string; label: string; created: number; revoked?: number };
type Registry = { keys: Record<string, Meta> };
const REG = "keys/registry-v1.json";
async function readReg(): Promise<Registry> {
  if (!process.env.BLOB_READ_WRITE_TOKEN) return { keys: {} };
  try { const r = await get(REG, { access: "private", useCache: false }); return r && r.statusCode === 200 ? ((await new Response(r.stream).json()) as Registry) : { keys: {} }; } catch { return { keys: {} }; }
}
const writeReg = (r: Registry) => put(REG, JSON.stringify(r), { access: "private", allowOverwrite: true, addRandomSuffix: false, contentType: "application/json" });

export async function createKey(label: string) {
  if (!secret() || !process.env.BLOB_READ_WRITE_TOKEN) throw new Error("API keys are not available on this deployment.");
  const r = await readReg();
  if (Object.keys(r.keys).length >= 20_000) throw new Error("Key capacity reached.");
  const k = makeKey();
  r.keys[k.id] = { id: k.id, label: label.slice(0, 60) || "My app", created: Date.now() };
  await writeReg(r);
  return k;
}
export async function keyInfo(id: string) { return (await readReg()).keys[id] ?? null; }
export async function revokeKey(id: string) {
  const r = await readReg();
  if (!r.keys[id]) return false;
  r.keys[id].revoked = Date.now();
  await writeReg(r);
  revoked = null;
  return true;
}

let revoked: { at: number; ids: Set<string> } | null = null;
/** Revoked ids, cached per instance for 5 minutes. */
export async function isRevoked(id: string) {
  if (!revoked || Date.now() - revoked.at > 5 * 60_000) {
    const r = await readReg().catch(() => ({ keys: {} }) as Registry);
    revoked = { at: Date.now(), ids: new Set(Object.values(r.keys).filter((k) => k.revoked).map((k) => k.id)) };
  }
  return revoked.ids.has(id);
}

// ---- usage --------------------------------------------------------------------------------------------------------
type Usage = Record<string, Record<string, number>>; // day -> endpoint -> count
const pending = new Map<string, Usage>();
let lastFlush = Date.now(), count = 0;
const day = () => new Date().toISOString().slice(0, 10);
const endpoint = (path: string) => path.replace(/^\/api\/(v1\/)?/, "").split("/").slice(0, 2).join("/").replace(/0x[0-9a-fA-F]+/g, ":id");

export function countUse(id: string, path: string) {
  const u = pending.get(id) ?? {};
  const d = (u[day()] ??= {});
  const e = endpoint(path);
  d[e] = (d[e] ?? 0) + 1;
  pending.set(id, u);
  count++;
  if (count >= 50 || Date.now() - lastFlush > 60_000) void flush();
}
async function flush() {
  if (!process.env.BLOB_READ_WRITE_TOKEN || !pending.size) return;
  const batch = new Map(pending); pending.clear(); count = 0; lastFlush = Date.now();
  for (const [id, add] of batch) {
    try {
      const cur = await usageOf(id);
      for (const [d, eps] of Object.entries(add)) { cur[d] ??= {}; for (const [e, n] of Object.entries(eps)) cur[d][e] = (cur[d][e] ?? 0) + n; }
      const keep = Object.fromEntries(Object.entries(cur).sort().slice(-35));
      await put(`keys/usage/${id}.json`, JSON.stringify(keep), { access: "private", allowOverwrite: true, addRandomSuffix: false, contentType: "application/json" });
    } catch { /* best effort */ }
  }
}
export async function usageOf(id: string): Promise<Usage> {
  try { const r = await get(`keys/usage/${id}.json`, { access: "private", useCache: false }); return r && r.statusCode === 200 ? ((await new Response(r.stream).json()) as Usage) : {}; } catch { return {}; }
}
