import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { get, put } from "@vercel/blob";

/**
 * Developer webhooks: an app registers an HTTPS URL and the events it wants; Amphora POSTs a signed JSON body when
 * one happens. Signature: header `x-amphora-signature: t=<unix>,v1=<hex HMAC-SHA256(secret, "<t>.<body>")>`.
 * A hook that fails 20 deliveries in a row is switched off. Stored in private Blob. Two values are returned once:
 * `token` manages the hook (only its hash is kept) and `signingSecret` signs deliveries.
 */
export const EVENTS = {
  "position.health": "A watched wallet's loan fell below your health factor (checked every 5 minutes, at most hourly).",
  "liquidation": "A liquidation on HyperEVM lenders at or above your minimum size.",
  "oracle.alert": "A lender's oracle drifted from Hyperliquid's price or stopped updating.",
  "param.change": "A lender or vault curator changed a risk setting (LTV, threshold, caps, freeze, pause, allocation).",
  "status.incident": "An Amphora data source or job went down.",
  "risk.system": "A lender, Morpho market or vault's safety grade fell, or liquidations would outrun the order book at a smaller drop."
} as const;
export type EventType = keyof typeof EVENTS;

export type Hook = {
  id: string; url: string; secretHash: string; signingSecret: string; events: EventType[];
  wallet?: `0x${string}`; hf?: number; minUsd?: number; protocols?: string[];
  created: number; fails: number; disabled?: boolean; delivered: number; lastAt?: number; lastStatus?: number;
  last: Record<string, number>;
};
type Store = { hooks: Record<string, Hook>; seen: Record<string, number> };

const PATH = "webhooks/hooks-v1.json";
const MAX_HOOKS = 1000, MAX_PER_HOST = 20, DISABLE_AFTER = 20;
const sha = (s: string) => createHash("sha256").update(s).digest("hex");

async function read(): Promise<Store> {
  if (!process.env.BLOB_READ_WRITE_TOKEN) return { hooks: {}, seen: {} };
  try {
    const r = await get(PATH, { access: "private", useCache: false });
    if (!r || r.statusCode !== 200) return { hooks: {}, seen: {} };
    const s = (await new Response(r.stream).json()) as Store;
    return { hooks: s.hooks ?? {}, seen: s.seen ?? {} };
  } catch { return { hooks: {}, seen: {} }; }
}
async function write(s: Store) {
  const cut = Date.now() - 7 * 86_400_000;
  for (const [k, t] of Object.entries(s.seen)) if (t < cut) delete s.seen[k];
  await put(PATH, JSON.stringify(s), { access: "private", allowOverwrite: true, addRandomSuffix: false, contentType: "application/json" });
}

// ---- URL safety: public HTTPS hosts only ----------------------------------------------------------------------
function privateIp(ip: string) {
  if (isIP(ip) === 6) {
    const x = ip.toLowerCase();
    if (x.startsWith("::ffff:")) return privateIp(x.slice(7));
    return x === "::1" || x === "::" || x.startsWith("fc") || x.startsWith("fd") || x.startsWith("fe80");
  }
  const [a, b] = ip.split(".").map(Number);
  return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
}
export async function checkUrl(raw: string): Promise<string | null> {
  let u: URL;
  try { u = new URL(raw); } catch { return "Not a valid URL."; }
  if (u.protocol !== "https:") return "Use an https:// URL.";
  if (u.username || u.password) return "Credentials in the URL are not allowed.";
  if (raw.length > 500) return "URL is too long.";
  const host = u.hostname.replace(/^\[|\]$/g, "");
  if (isIP(host)) return "Use a hostname, not an IP address.";
  if (/(^localhost$|\.local$|\.internal$|\.localhost$)/i.test(host)) return "That host is not reachable from the internet.";
  try {
    const addrs = await lookup(host, { all: true });
    if (!addrs.length || addrs.some((a) => privateIp(a.address))) return "That host resolves to a private address.";
  } catch { return "That host does not resolve."; }
  return null;
}

// ---- management -----------------------------------------------------------------------------------------------
export type HookInput = { url: string; events: string[]; wallet?: string; hf?: number; minUsd?: number; protocols?: string[] };
export const publicHook = (h: Hook) => ({ id: h.id, url: h.url, events: h.events, wallet: h.wallet, hf: h.hf, minUsd: h.minUsd, protocols: h.protocols, created: h.created, disabled: !!h.disabled, fails: h.fails, delivered: h.delivered, lastAt: h.lastAt, lastStatus: h.lastStatus });

export async function createHook(i: HookInput): Promise<{ hook: ReturnType<typeof publicHook>; token: string; signingSecret: string } | { error: string }> {
  const events = [...new Set(i.events)].filter((e): e is EventType => e in EVENTS);
  if (!events.length) return { error: `Pick at least one event: ${Object.keys(EVENTS).join(", ")}.` };
  const bad = await checkUrl(i.url);
  if (bad) return { error: bad };
  let wallet: Hook["wallet"];
  if (events.includes("position.health")) {
    if (!i.wallet || !/^0x[0-9a-fA-F]{40}$/.test(i.wallet)) return { error: "position.health needs a wallet address." };
    wallet = i.wallet.toLowerCase() as Hook["wallet"];
  }
  const hf = i.hf == null ? 1.2 : Number(i.hf);
  if (!(hf > 1 && hf <= 3)) return { error: "hf must be between 1 and 3." };
  const minUsd = i.minUsd == null ? 10_000 : Math.max(100, Number(i.minUsd) || 0);
  const protocols = Array.isArray(i.protocols) ? i.protocols.map(String).map((p) => p.toLowerCase()).slice(0, 10) : undefined;
  if (!process.env.BLOB_READ_WRITE_TOKEN) return { error: "Webhooks are not available on this deployment." };
  const s = await read();
  const all = Object.values(s.hooks);
  if (all.length >= MAX_HOOKS) return { error: "Webhook capacity reached; try again later." };
  const host = new URL(i.url).hostname;
  if (all.filter((h) => new URL(h.url).hostname === host).length >= MAX_PER_HOST) return { error: `At most ${MAX_PER_HOST} webhooks per host.` };
  const id = `wh_${randomBytes(9).toString("base64url")}`;
  const secret = `whtok_${randomBytes(24).toString("base64url")}`;
  const signingSecret = `whsec_${randomBytes(24).toString("base64url")}`;
  const hook: Hook = { id, url: i.url, secretHash: sha(secret), signingSecret, events, wallet, hf: events.includes("position.health") ? hf : undefined, minUsd: events.includes("liquidation") ? minUsd : undefined, protocols, created: Date.now(), fails: 0, delivered: 0, last: {} };
  s.hooks[id] = hook;
  await write(s);
  return { hook: publicHook(hook), token: secret, signingSecret };
}

/** Looks a hook up by id and checks the bearer secret in constant time. */
export async function authHook(id: string, secret: string | null): Promise<{ s: Store; h: Hook } | null> {
  if (!secret) return null;
  const s = await read();
  const h = s.hooks[id];
  if (!h) return null;
  const a = Buffer.from(h.secretHash), b = Buffer.from(sha(secret));
  return a.length === b.length && timingSafeEqual(a, b) ? { s, h } : null;
}
export async function deleteHook(id: string, secret: string | null) {
  const x = await authHook(id, secret);
  if (!x) return false;
  delete x.s.hooks[id];
  await write(x.s);
  return true;
}

// ---- delivery -------------------------------------------------------------------------------------------------

async function deliver(h: Hook, type: EventType | "ping", data: unknown): Promise<number> {
  const body = JSON.stringify({ id: `evt_${randomBytes(9).toString("base64url")}`, type, at: Date.now(), data });
  const t = Math.floor(Date.now() / 1000);
  const sig = createHmac("sha256", h.signingSecret).update(`${t}.${body}`).digest("hex");
  let status = 0;
  try {
    if (await checkUrl(h.url)) throw new Error("unsafe");
    const r = await fetch(h.url, { method: "POST", redirect: "manual", signal: AbortSignal.timeout(5000), headers: { "content-type": "application/json", "user-agent": "Amphora-Webhooks/1", "x-amphora-event": type, "x-amphora-signature": `t=${t},v1=${sig}` }, body });
    status = r.status;
  } catch { status = 0; }
  h.lastAt = Date.now(); h.lastStatus = status;
  if (status >= 200 && status < 300) { h.fails = 0; h.delivered++; }
  else if (type !== "ping" && ++h.fails >= DISABLE_AFTER) h.disabled = true;
  return status;
}

export async function pingHook(id: string, secret: string | null) {
  const x = await authHook(id, secret);
  if (!x) return null;
  const status = await deliver(x.h, "ping", { message: "Test delivery from Amphora." });
  if (status >= 200 && status < 300 && x.h.disabled) { x.h.disabled = false; x.h.fails = 0; }
  await write(x.s);
  return status;
}

type Item = { key: string; protocol?: string; usd?: number; data: unknown };
/** Send each new item (deduplicated by key across runs) to every hook subscribed to the event. */
export async function emit(type: Exclude<EventType, "position.health">, items: Item[]) {
  if (!items.length || !process.env.BLOB_READ_WRITE_TOKEN) return { sent: 0 };
  const s = await read();
  const fresh = items.filter((i) => !s.seen[`${type}:${i.key}`]);
  if (!fresh.length) return { sent: 0 };
  const now = Date.now();
  fresh.forEach((i) => { s.seen[`${type}:${i.key}`] = now; });
  const jobs: Promise<number>[] = [];
  for (const h of Object.values(s.hooks)) {
    if (h.disabled || !h.events.includes(type)) continue;
    for (const i of fresh) {
      if (h.protocols?.length && i.protocol && !h.protocols.includes(i.protocol.toLowerCase())) continue;
      if (type === "liquidation" && (i.usd ?? 0) < (h.minUsd ?? 0)) continue;
      jobs.push(deliver(h, type, i.data));
      if (jobs.length >= 200) break;
    }
  }
  const res = await Promise.all(jobs);
  await write(s);
  return { sent: res.filter((x) => x >= 200 && x < 300).length, attempted: res.length };
}

/** position.health: every 5 minutes, at most once an hour per hook while the loan stays below its line. */
export async function emitHealth(loansOf: (w: `0x${string}`) => Promise<{ label: string; hf: number; rescue: string }[]>) {
  if (!process.env.BLOB_READ_WRITE_TOKEN) return { sent: 0 };
  const s = await read();
  const hooks = Object.values(s.hooks).filter((h) => !h.disabled && h.events.includes("position.health") && h.wallet);
  if (!hooks.length) return { sent: 0 };
  const memo = new Map<string, Promise<{ label: string; hf: number; rescue: string }[]>>();
  const now = Date.now();
  let sent = 0, touched = false;
  for (const h of hooks.slice(0, 300)) {
    if (!memo.has(h.wallet!)) memo.set(h.wallet!, loansOf(h.wallet!).catch(() => []));
    const low = (await memo.get(h.wallet!)!).filter((l) => l.hf < (h.hf ?? 1.2)).sort((a, b) => a.hf - b.hf);
    if (!low.length || now - (h.last.health ?? 0) < 3600_000) continue;
    const st = await deliver(h, "position.health", { wallet: h.wallet, threshold: h.hf, loans: low.map((l) => ({ label: l.label, healthFactor: Math.round(l.hf * 1000) / 1000, position: l.rescue })) });
    h.last.health = now; touched = true;
    if (st >= 200 && st < 300) sent++;
  }
  if (touched) await write(s);
  return { sent };
}
