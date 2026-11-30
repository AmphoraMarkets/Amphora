import { NextResponse, after } from "next/server";
import { recordClientError } from "@/lib/clientErrors";

/**
 * Content-Security-Policy violation reports (report-only policy in next.config). Stored with browser errors as
 * "CSP <directive> <host>" so /stats shows what the full policy would block before it is enforced.
 */
export async function POST(req: Request) {
  const text = await req.text().catch(() => "");
  if (!text || text.length > 8000) return new NextResponse(null, { status: 204 });
  try {
    const j = JSON.parse(text);
    const list = Array.isArray(j) ? j.map((x) => x.body ?? x) : [j["csp-report"] ?? j];
    for (const r of list.slice(0, 5)) {
      const dir = String(r["effective-directive"] ?? r.effectiveDirective ?? r["violated-directive"] ?? "").split(" ")[0];
      const blocked = String(r["blocked-uri"] ?? r.blockedURL ?? "");
      const host = /^https?:/.test(blocked) ? new URL(blocked).host : blocked.slice(0, 40);
      const doc = String(r["document-uri"] ?? r.documentURL ?? "/");
      const path = /^https?:/.test(doc) ? new URL(doc).pathname : "/";
      if (!dir || /^(chrome|moz|safari)-extension/.test(blocked)) continue;
      after(() => recordClientError({ msg: `CSP ${dir} ${host || "inline"}`, path: path.replace(/0x[0-9a-fA-F]{40,}/g, ":address").slice(0, 120), device: "csp" }).catch(() => {}));
    }
  } catch { /* ignore malformed reports */ }
  return new NextResponse(null, { status: 204 });
}
