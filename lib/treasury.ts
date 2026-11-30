import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { get, put, del } from "@vercel/blob";
import * as webpush from "web-push";
import type { Address } from "viem";
import { felixTroves, lenderPositions } from "./onchain";
import { morphoPositions, vaultPositions } from "./morphoApi";
import { grades } from "./grades";

/**
 * Treasury mode for DAOs and funds: several wallets as one portfolio with a written risk policy. Amphora checks the
 * policy every 30 minutes and pushes new breaches to the treasury's devices. A treasury is reached with its id plus a
 * token (only a hash of the token is stored).
 */
export type Policy = { maxLenderShare: number; minGrade: "A" | "B" | "C" | "D"; minHealth: number; minWithdrawable: number };
export type Treasury = { id: string; name: string; wallets: Address[]; policy: Policy; tokenHash: string; created: number; subs: webpush.PushSubscription[]; alerted: Record<string, number> };
export type Exposure = { wallet: Address; where: string; key: string; kind: "supply" | "borrow" | "vault" | "trove"; usd: number; health: number | null; grade: string | null; withdrawable: number | null };
export type Breach = { key: string; rule: string; text: string };
export type Report = { at: number; totalUsd: number; debtUsd: number; netUsd: number; byPlace: { where: string; key: string; usd: number; share: number; grade: string | null }[]; exposures: Exposure[]; minHealth: number | null; breaches: Breach[] };

export const DEFAULT_POLICY: Policy = { maxLenderShare: 0.3, minGrade: "B", minHealth: 1.5, minWithdrawable: 0.1 };
const path = (id: string) => `treasury/${id}.json`;
const INDEX = "treasury/index-v1.json";
const sha = (s: string) => createHash("sha256").update(s).digest("hex");
const ORDER = { A: 0, B: 1, C: 2, D: 3 } as const;

async function readJson<T>(p: string): Promise<T | null> {
  if (!process.env.BLOB_READ_WRITE_TOKEN) return null;
  try { const r = await get(p, { access: "private", useCache: false }); return r && r.statusCode === 200 ? ((await new Response(r.stream).json()) as T) : null; } catch { return null; }
}
const save = (t: Treasury) => put(path(t.id), JSON.stringify(t), { access: "private", allowOverwrite: true, addRandomSuffix: false, contentType: "application/json" });

function clean(input: { name?: unknown; wallets?: unknown; policy?: Partial<Policy> }) {
  const wallets = [...new Set((Array.isArray(input.wallets) ? input.wallets : []).map((w) => String(w).trim().toLowerCase()).filter((w) => /^0x[0-9a-f]{40}$/.test(w)))].slice(0, 20) as Address[];
  const p = { ...DEFAULT_POLICY, ...(input.policy ?? {}) };
  const policy: Policy = {
    maxLenderShare: Math.min(1, Math.max(0.05, Number(p.maxLenderShare) || DEFAULT_POLICY.maxLenderShare)),
    minGrade: (["A", "B", "C", "D"] as const).includes(p.minGrade as never) ? p.minGrade : "B",
    minHealth: Math.min(5, Math.max(1.05, Number(p.minHealth) || DEFAULT_POLICY.minHealth)),
    minWithdrawable: Math.min(1, Math.max(0, Number(p.minWithdrawable) || 0))
  };
  return { name: String(input.name ?? "Treasury").slice(0, 60), wallets, policy };
}

export async function createTreasury(input: { name?: unknown; wallets?: unknown; policy?: Partial<Policy> }) {
  if (!process.env.BLOB_READ_WRITE_TOKEN) throw new Error("Treasury mode is not available on this deployment.");
  const c = clean(input);
  if (!c.wallets.length) throw new Error("Add at least one wallet address.");
  const idx = (await readJson<string[]>(INDEX)) ?? [];
  if (idx.length >= 2000) throw new Error("Treasury capacity reached.");
  const id = `tr_${randomBytes(8).toString("base64url")}`, token = `trtok_${randomBytes(18).toString("base64url")}`;
  await save({ id, ...c, tokenHash: sha(token), created: Date.now(), subs: [], alerted: {} });
  await put(INDEX, JSON.stringify([...idx, id]), { access: "private", allowOverwrite: true, addRandomSuffix: false, contentType: "application/json" });
  return { id, token };
}

export async function openTreasury(id: string, token: string | null): Promise<Treasury | null> {
  if (!/^tr_[A-Za-z0-9_-]{8,20}$/.test(id) || !token) return null;
  const t = await readJson<Treasury>(path(id));
  if (!t) return null;
  const a = Buffer.from(t.tokenHash), b = Buffer.from(sha(token));
  return a.length === b.length && timingSafeEqual(a, b) ? t : null;
}
export async function updateTreasury(t: Treasury, input: { name?: unknown; wallets?: unknown; policy?: Partial<Policy> }) {
  const c = clean({ name: input.name ?? t.name, wallets: input.wallets ?? t.wallets, policy: { ...t.policy, ...(input.policy ?? {}) } });
  if (!c.wallets.length) throw new Error("Keep at least one wallet.");
  Object.assign(t, c);
  await save(t);
  return t;
}
export async function addSubscription(t: Treasury, sub: webpush.PushSubscription) {
  if (!sub?.endpoint?.startsWith("https://")) throw new Error("Bad subscription");
  t.subs = [...t.subs.filter((s) => s.endpoint !== sub.endpoint), sub].slice(-10);
  await save(t);
}
export async function deleteTreasury(t: Treasury) {
  await del(`${path(t.id)}`).catch(() => {});
  const idx = (await readJson<string[]>(INDEX)) ?? [];
  await put(INDEX, JSON.stringify(idx.filter((x) => x !== t.id)), { access: "private", allowOverwrite: true, addRandomSuffix: false, contentType: "application/json" });
}

/** Reads every wallet's positions and checks them against the policy. */
export async function report(t: Pick<Treasury, "wallets" | "policy">): Promise<Report> {
  const gs = await grades().catch(() => []);
  const g = new Map(gs.map((x) => [x.key, x]));
  const ex: Exposure[] = [];
  await Promise.all(t.wallets.map(async (w) => {
    const [pools, troves, morpho, vaults] = await Promise.all([lenderPositions(w).catch(() => []), felixTroves(w).catch(() => []), morphoPositions(w).catch(() => []), vaultPositions(w).catch(() => [])]);
    for (const p of pools) {
      const lg = g.get(p.id);
      if (p.collateralUsd > 1) ex.push({ wallet: w, where: p.name, key: p.id, kind: "supply", usd: p.collateralUsd, health: p.debtUsd > 1 ? p.healthFactor : null, grade: lg?.grade ?? null, withdrawable: lg?.checks.find((c) => c.key === "liquidity") ? Math.min(1, lg.checks.find((c) => c.key === "liquidity")!.score * 0.15) : null });
      if (p.debtUsd > 1) ex.push({ wallet: w, where: p.name, key: p.id, kind: "borrow", usd: p.debtUsd, health: p.healthFactor, grade: lg?.grade ?? null, withdrawable: null });
    }
    for (const tr of troves) ex.push({ wallet: w, where: `Felix ${tr.branch}`, key: "felix", kind: "trove", usd: tr.collUsd, health: tr.healthFactor, grade: g.get("felix")?.grade ?? null, withdrawable: null });
    for (const m of morpho) {
      const base = { wallet: w, where: `Morpho ${m.market.collateral.symbol}/${m.market.loan.symbol}`, key: `morpho:${m.market.id.toLowerCase()}`, grade: g.get(`morpho:${m.market.id.toLowerCase()}`)?.grade ?? null, withdrawable: null };
      if (m.collateralUsd > 1) ex.push({ ...base, kind: "supply", usd: m.collateralUsd, health: m.debtUsd > 1 ? m.healthFactor : null });
      if (m.debtUsd > 1) ex.push({ ...base, kind: "borrow", usd: m.debtUsd, health: m.healthFactor });
    }
    for (const v of vaults) ex.push({ wallet: w, where: v.vault.name, key: `vault:${v.vault.address.toLowerCase()}`, kind: "vault", usd: v.usd, health: null, grade: g.get(`vault:${v.vault.address.toLowerCase()}`)?.grade ?? null, withdrawable: v.vault.liquidShare ?? null });
  }));
  const assets = ex.filter((e) => e.kind !== "borrow");
  const totalUsd = assets.reduce((a, e) => a + e.usd, 0);
  const borrowUsd = ex.filter((e) => e.kind === "borrow").reduce((a, e) => a + e.usd, 0);
  // Concentration is measured on what the treasury has placed (supplied, collateral, vault deposits), by place.
  const places = new Map<string, { where: string; key: string; usd: number; grade: string | null }>();
  for (const e of assets) { const x = places.get(e.key) ?? { where: e.where, key: e.key, usd: 0, grade: e.grade }; x.usd += e.usd; places.set(e.key, x); }
  const byPlace = [...places.values()].map((x) => ({ ...x, share: x.usd / (totalUsd || 1) })).sort((a, b) => b.usd - a.usd);
  const healths = ex.map((e) => e.health).filter((h): h is number => h != null && Number.isFinite(h));
  const minHealth = healths.length ? Math.min(...healths) : null;
  const P = t.policy, breaches: Breach[] = [];
  for (const x of byPlace) {
    if (x.share > P.maxLenderShare) breaches.push({ key: `share:${x.key}`, rule: "Max per place", text: `${(x.share * 100).toFixed(0)}% sits in ${x.where}; the policy allows ${(P.maxLenderShare * 100).toFixed(0)}%.` });
    if (x.grade && ORDER[x.grade as keyof typeof ORDER] > ORDER[P.minGrade]) breaches.push({ key: `grade:${x.key}:${x.grade}`, rule: "Minimum grade", text: `${x.where} is graded ${x.grade}; the policy needs ${P.minGrade} or better.` });
  }
  for (const e of ex.filter((x) => x.kind !== "supply" || !x.key.startsWith("morpho:"))) if (e.health != null && Number.isFinite(e.health) && e.health < P.minHealth) breaches.push({ key: `health:${e.wallet}:${e.key}`, rule: "Minimum health", text: `${e.where} loan of ${e.wallet.slice(0, 6)}…${e.wallet.slice(-4)} has health ${e.health.toFixed(2)}; the policy needs ${P.minHealth}.` });
  for (const e of ex) if (e.kind === "vault" && e.withdrawable != null && e.withdrawable < P.minWithdrawable) breaches.push({ key: `liq:${e.key}`, rule: "Withdrawable", text: `Only ${(e.withdrawable * 100).toFixed(0)}% of ${e.where} can be withdrawn now; the policy needs ${(P.minWithdrawable * 100).toFixed(0)}%.` });
  return { at: Date.now(), totalUsd, debtUsd: borrowUsd, netUsd: totalUsd - borrowUsd, byPlace, exposures: ex.sort((a, b) => b.usd - a.usd), minHealth, breaches: [...new Map(breaches.map((b) => [b.key, b])).values()] };
}

/** Every 30 minutes: check every treasury and push new breaches (each one at most once a day). */
export async function runTreasuries() {
  const ids = (await readJson<string[]>(INDEX)) ?? [];
  const pub = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY, priv = process.env.VAPID_PRIVATE_KEY;
  if (pub && priv) webpush.setVapidDetails("https://github.com/AmphoraMarkets/Amphora", pub, priv);
  let checked = 0, sent = 0;
  for (const id of ids.slice(0, 300)) {
    const t = await readJson<Treasury>(path(id));
    if (!t || !t.subs.length) continue;
    const r = await report(t).catch(() => null);
    if (!r) continue;
    checked++;
    const now = Date.now();
    const fresh = r.breaches.filter((b) => now - (t.alerted[b.key] ?? 0) > 86_400_000);
    if (!fresh.length) continue;
    for (const s of t.subs) {
      try { await webpush.sendNotification(s, JSON.stringify({ title: `${t.name}: ${fresh.length} policy breach${fresh.length > 1 ? "es" : ""}`, body: fresh.slice(0, 2).map((b) => b.text).join(" "), url: `/treasury?id=${t.id}` }), { TTL: 6 * 3600 }); sent++; }
      catch (e) { const code = (e as { statusCode?: number }).statusCode; if (code === 404 || code === 410) t.subs = t.subs.filter((x) => x.endpoint !== s.endpoint); }
    }
    fresh.forEach((b) => { t.alerted[b.key] = now; });
    for (const [k, v] of Object.entries(t.alerted)) if (now - v > 7 * 86_400_000) delete t.alerted[k];
    await save(t);
  }
  return { treasuries: ids.length, checked, sent };
}
