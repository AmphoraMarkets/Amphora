import { upgradeWebSocket, type WebSocketData } from "@vercel/functions";
import { isRevoked, keyId } from "@/lib/apiKeys";
import { STREAM_LIFETIME_MS, STREAM_LIMITS, TOPIC_HELP, digest, parseTopic, stable, type Topic } from "@/lib/stream";

export const dynamic = "force-dynamic";
export const maxDuration = 800;

/**
 * Live WebSocket stream. Connect to wss://<host>/api/stream (or /api/v1/stream), optionally with ?key=amk_… for higher
 * limits, then send {"subscribe":["rates:HYPE/USDC","wallet:0x…","radar","status"]}. Every subscribed topic gets a
 * snapshot right away and an update whenever its data changes. Before the connection's lifetime ends the server sends
 * {"type":"bye","reconnect":true} so clients can reconnect without a gap.
 */
export async function GET(req: Request) {
  const url = new URL(req.url);
  if ((req.headers.get("upgrade") ?? "").toLowerCase() !== "websocket") {
    return Response.json({ error: "Expected a WebSocket upgrade", connect: `wss://${url.host}/api/v1/stream`, send: { subscribe: Object.keys(TOPIC_HELP) }, topics: TOPIC_HELP, limits: STREAM_LIMITS }, { status: 426, headers: { upgrade: "websocket" } });
  }
  let kid = keyId(url.searchParams.get("key"));
  if (kid && (await isRevoked(kid))) kid = null;
  const lim = kid ? STREAM_LIMITS.key : STREAM_LIMITS.anonymous;
  const origin = url.origin;

  try {
  return await upgradeWebSocket((ws) => {
    const subs = new Map<string, { t: Topic; last: string; timer: ReturnType<typeof setInterval> }>();
    const send = (m: unknown) => { try { ws.send(JSON.stringify(m)); } catch { /* closed */ } };
    const poll = async (name: string) => {
      const s = subs.get(name);
      if (!s) return;
      try {
        const r = await fetch(origin + s.t.path, { headers: { accept: "application/json", ...(process.env.CRON_SECRET ? { "x-amphora-internal": process.env.CRON_SECRET } : {}) } });
        const data = await r.json();
        if (!r.ok) { send({ type: "error", topic: name, error: data?.error ?? `HTTP ${r.status}` }); return; }
        const d = digest(stable(data));
        if (d === s.last) return;
        s.last = d;
        send({ type: "update", topic: name, at: new Date().toISOString(), data });
      } catch (e) { send({ type: "error", topic: name, error: String((e as Error).message).slice(0, 120) }); }
    };
    const end = setTimeout(() => { send({ type: "bye", reconnect: true, reason: "lifetime" }); ws.close(1000, "reconnect"); }, STREAM_LIFETIME_MS);
    const ping = setInterval(() => send({ type: "ping", at: new Date().toISOString() }), 25_000);
    send({ type: "hello", topics: TOPIC_HELP, limits: lim, keyed: !!kid, closesInMs: STREAM_LIFETIME_MS });

    ws.on("message", (raw: WebSocketData) => {
      let msg: { subscribe?: unknown; unsubscribe?: unknown };
      try { msg = JSON.parse(String(raw)); } catch { send({ type: "error", error: "Send JSON, e.g. {\"subscribe\":[\"radar\"]}" }); return; }
      for (const n of Array.isArray(msg.unsubscribe) ? msg.unsubscribe.map(String) : []) {
        const pt = parseTopic(n);
        const s = subs.get("error" in pt ? n : pt.name);
        if (s) { clearInterval(s.timer); subs.delete(s.t.name); send({ type: "unsubscribed", topic: s.t.name }); }
      }
      for (const raw of Array.isArray(msg.subscribe) ? msg.subscribe.map(String).slice(0, 50) : []) {
        const t = parseTopic(raw);
        if ("error" in t) { send({ type: "error", error: t.error }); continue; }
        if (subs.has(t.name)) continue;
        const wallets = [...subs.keys()].filter((k) => k.startsWith("wallet:")).length;
        if (subs.size >= lim.topics || (t.name.startsWith("wallet:") && wallets >= lim.wallets)) { send({ type: "error", topic: t.name, error: `Limit reached (${lim.topics} topics, ${lim.wallets} wallets${kid ? "" : "; an API key raises it"})` }); continue; }
        subs.set(t.name, { t, last: "", timer: setInterval(() => poll(t.name), t.everyMs) });
        send({ type: "subscribed", topic: t.name, everyMs: t.everyMs });
        void poll(t.name);
      }
    });
    ws.on("close", () => { clearTimeout(end); clearInterval(ping); for (const s of subs.values()) clearInterval(s.timer); subs.clear(); });
  }, { maxPayload: 16 * 1024 });
  } catch (e) {
    return Response.json({ error: String((e as Error).message) }, { status: 501 });
  }
}
