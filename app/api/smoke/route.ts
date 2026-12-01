import { beat } from "@/lib/status";

export const dynamic = "force-dynamic";

/** The hourly live-site test (GitHub Actions) reports here; /status shows it under Jobs. Needs CRON_SECRET. */
export async function POST(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) return new Response("Unauthorized", { status: 401 });
  const body = (await req.json().catch(() => null)) as { ok?: boolean; failed?: string[] } | null;
  if (!body || typeof body.ok !== "boolean") return Response.json({ error: "send {ok, failed}" }, { status: 400 });
  const failed = (body.failed ?? []).map((f) => String(f).slice(0, 60)).slice(0, 5);
  await beat("smoke", body.ok, body.ok ? undefined : `failed: ${failed.join(", ") || "see the GitHub run"}`);
  return Response.json({ ok: true });
}
