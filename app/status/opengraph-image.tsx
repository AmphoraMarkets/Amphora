import { pageImage, OG_SIZE } from "@/lib/ogPage";
import { overall, runChecks } from "@/lib/status";

export const runtime = "nodejs";
export const revalidate = 300;
export const size = OG_SIZE;
export const contentType = "image/png";
export const alt = "Amphora status";

const HEAD = { ok: "All systems operational.", degraded: "Some systems degraded.", down: "Part of Amphora is down.", off: "Status unknown." } as const;

export default async function Image() {
  const c = await runChecks().catch(() => []);
  const live = c.filter((x) => x.status !== "off");
  const lvl = c.length ? overall(c) : "off";
  return pageImage({ eyebrow: "Live status", title: HEAD[lvl], accent: lvl === "ok" ? "operational" : undefined, sub: "Chains, data, routing, keepers and contract roles, checked every minute.", stat: live.length ? `${live.filter((x) => x.status === "ok").length}/${live.length}` : undefined, statLabel: "Checks passing" });
}
