import { createHash } from "crypto";
import { BORROWS, COLLATERALS } from "./rates";

/**
 * Amphora live stream: topics a WebSocket client can subscribe to, where each one's data comes from and how often it
 * is polled. The stream reads Amphora's own public endpoints (so the CDN cache absorbs repeated reads) and pushes an
 * update only when a topic's data actually changed.
 */
export type Topic = { name: string; path: string; everyMs: number };

export const STREAM_LIMITS = { anonymous: { topics: 4, wallets: 1 }, key: { topics: 20, wallets: 10 } };
/** Close a little before the function's max duration and tell the client to reconnect. */
export const STREAM_LIFETIME_MS = 780_000;

export const TOPIC_HELP: Record<string, string> = {
  "rates:<COLL>/<BORROW>": `Best borrow rates for a pair across lenders. COLL: ${Object.keys(COLLATERALS).join(", ")}; BORROW: ${Object.keys(BORROWS).join(", ")}.`,
  "wallet:<0x…>": "A wallet's loans and health on HyperLend, HypurrFi, Morpho, Felix and Euler.",
  radar: "Loans close to liquidation and recent liquidations on HyperEVM.",
  status: "Health of every dependency Amphora uses, plus open incidents."
};

export function parseTopic(raw: string): Topic | { error: string } {
  const t = raw.trim();
  if (t === "radar") return { name: t, path: "/api/radar", everyMs: 60_000 };
  if (t === "status") return { name: t, path: "/api/status", everyMs: 60_000 };
  const r = /^rates:([A-Za-z]+)\/([A-Za-z0-9]+)$/.exec(t);
  if (r) {
    const c = Object.keys(COLLATERALS).find((k) => k.toLowerCase() === r[1].toLowerCase());
    const b = Object.keys(BORROWS).find((k) => k.toLowerCase() === r[2].toLowerCase());
    if (!c || !b) return { error: `Unknown pair ${r[1]}/${r[2]}` };
    return { name: `rates:${c}/${b}`, path: `/api/rates?collateral=${c}&borrow=${b}`, everyMs: 30_000 };
  }
  const w = /^wallet:(0x[0-9a-fA-F]{40})$/.exec(t);
  if (w) return { name: `wallet:${w[1].toLowerCase()}`, path: `/api/lenders?user=${w[1]}`, everyMs: 30_000 };
  return { error: `Unknown topic "${t.slice(0, 60)}". Topics: ${Object.keys(TOPIC_HELP).join(", ")}` };
}

export const digest = (v: unknown) => createHash("sha1").update(JSON.stringify(v)).digest("base64url");

/** Drop fields that change on every read (timestamps) so an update means the data changed. */
export function stable(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(stable);
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v as Record<string, unknown>).filter(([k]) => !/^(at|updatedAt|generatedAt|ts|time|now)$/.test(k)).map(([k, x]) => [k, stable(x)]));
  return v;
}
