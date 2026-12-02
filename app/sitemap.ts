import { PAIRS } from "@/lib/compare";
import type { MetadataRoute } from "next";
import { SITE } from "@/lib/site";
import { loadRisk } from "@/lib/riskdata";

export const revalidate = 3600;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const now = new Date();
  const base: MetadataRoute.Sitemap = [
    { url: `${SITE}/`, lastModified: now, changeFrequency: "daily", priority: 1 },
    { url: `${SITE}/app`, lastModified: now, changeFrequency: "daily", priority: 0.8 },
    { url: `${SITE}/app/borrow`, lastModified: now, changeFrequency: "hourly", priority: 0.9 },
    { url: `${SITE}/app/earn`, lastModified: now, changeFrequency: "hourly", priority: 0.8 },
    { url: `${SITE}/app/markets`, lastModified: now, changeFrequency: "hourly", priority: 0.9 },
    { url: `${SITE}/app/start`, lastModified: now, changeFrequency: "monthly", priority: 0.8 },
    { url: `${SITE}/app/history`, lastModified: now, changeFrequency: "weekly", priority: 0.5 },
    { url: `${SITE}/app/watch`, lastModified: now, changeFrequency: "weekly", priority: 0.5 },
    { url: `${SITE}/app/swap`, lastModified: now, changeFrequency: "daily", priority: 0.7 },
    { url: `${SITE}/app/elysium`, lastModified: now, changeFrequency: "daily", priority: 0.8 },
    { url: `${SITE}/docs`, lastModified: now, changeFrequency: "weekly", priority: 0.7 },
    { url: `${SITE}/compare`, lastModified: now, changeFrequency: "daily", priority: 0.7 },
    ...PAIRS.map((p) => ({ url: `${SITE}/compare/${p}`, lastModified: now, changeFrequency: "daily" as const, priority: 0.6 })),
    { url: `${SITE}/terms`, lastModified: now, changeFrequency: "monthly", priority: 0.3 },
    { url: `${SITE}/privacy`, lastModified: now, changeFrequency: "monthly", priority: 0.3 },
    { url: `${SITE}/launch`, lastModified: now, changeFrequency: "daily", priority: 0.7 },
    { url: `${SITE}/security`, lastModified: now, changeFrequency: "monthly", priority: 0.5 },
    { url: `${SITE}/numbers`, lastModified: now, changeFrequency: "daily", priority: 0.6 },
    { url: `${SITE}/morpho`, lastModified: now, changeFrequency: "daily", priority: 0.5 },
    { url: `${SITE}/liquidation-map`, lastModified: now, changeFrequency: "daily", priority: 0.5 },
    { url: `${SITE}/grades`, lastModified: now, changeFrequency: "daily", priority: 0.5 },
    { url: `${SITE}/real-yield`, lastModified: now, changeFrequency: "daily", priority: 0.5 },
    { url: `${SITE}/webhooks`, lastModified: now, changeFrequency: "daily", priority: 0.5 },
    { url: `${SITE}/state`, lastModified: now, changeFrequency: "daily", priority: 0.5 },
    { url: `${SITE}/vault`, lastModified: now, changeFrequency: "daily", priority: 0.5 },
    { url: `${SITE}/badges`, lastModified: now, changeFrequency: "daily", priority: 0.5 },
    { url: `${SITE}/curators`, lastModified: now, changeFrequency: "daily", priority: 0.5 },
    { url: `${SITE}/sandbox`, lastModified: now, changeFrequency: "daily", priority: 0.5 },
    { url: `${SITE}/mcp`, lastModified: now, changeFrequency: "daily", priority: 0.5 },
    { url: `${SITE}/pending`, lastModified: now, changeFrequency: "daily", priority: 0.5 },
    { url: `${SITE}/data`, lastModified: now, changeFrequency: "daily", priority: 0.5 },
    { url: `${SITE}/incidents`, lastModified: now, changeFrequency: "daily", priority: 0.5 },
    { url: `${SITE}/developers`, lastModified: now, changeFrequency: "weekly", priority: 0.5 },
    { url: `${SITE}/liquidators`, lastModified: now, changeFrequency: "daily", priority: 0.5 },
    { url: `${SITE}/revenue`, lastModified: now, changeFrequency: "daily", priority: 0.5 },
    { url: `${SITE}/treasury`, lastModified: now, changeFrequency: "daily", priority: 0.5 },
    { url: `${SITE}/redemptions`, lastModified: now, changeFrequency: "daily", priority: 0.5 },
    { url: `${SITE}/safe`, lastModified: now, changeFrequency: "daily", priority: 0.5 },
    { url: `${SITE}/stream`, lastModified: now, changeFrequency: "daily", priority: 0.5 },
    { url: `${SITE}/app/curate`, lastModified: now, changeFrequency: "weekly", priority: 0.5 },
    ...["quickstart", "concepts", "borrowing", "loan-tools", "automation", "earning", "risk-engine", "safety", "safe-app", "curator-tools", "api", "sdk", "stream", "integrations", "contracts", "data-sources", "faq"].map((s) => ({ url: `${SITE}/docs/${s}`, lastModified: now, changeFrequency: "weekly" as const, priority: 0.5 })),
    { url: `${SITE}/bad-debt`, lastModified: now, changeFrequency: "daily", priority: 0.5 },
    { url: `${SITE}/oracles`, lastModified: now, changeFrequency: "hourly", priority: 0.5 },
    { url: `${SITE}/changes`, lastModified: now, changeFrequency: "hourly", priority: 0.5 },
    { url: `${SITE}/lenders`, lastModified: now, changeFrequency: "daily", priority: 0.6 },
    ...["hyperlend", "hypurrfi", "felix"].map((id) => ({ url: `${SITE}/lenders/${id}`, lastModified: now, changeFrequency: "hourly" as const, priority: 0.5 })),
    { url: `${SITE}/vaults`, lastModified: now, changeFrequency: "hourly", priority: 0.6 },
    { url: `${SITE}/changelog`, lastModified: now, changeFrequency: "weekly", priority: 0.5 },
    { url: `${SITE}/help`, lastModified: now, changeFrequency: "weekly", priority: 0.6 },
    { url: `${SITE}/status`, lastModified: now, changeFrequency: "hourly", priority: 0.4 },
    { url: `${SITE}/track-record`, lastModified: now, changeFrequency: "daily", priority: 0.6 },
    ...(process.env.NEXT_PUBLIC_TOKEN_ADDRESS ? [{ url: `${SITE}/token`, lastModified: now, changeFrequency: "daily" as const, priority: 0.7 }] : []),
    { url: `${SITE}/radar`, lastModified: now, changeFrequency: "hourly", priority: 0.6 },
    { url: `${SITE}/widget`, lastModified: now, changeFrequency: "weekly", priority: 0.6 }
  ];
  try {
    const rows = await loadRisk();
    for (const r of rows) base.push({ url: `${SITE}/app/markets/${r.coin}`, lastModified: now, changeFrequency: "hourly", priority: 0.6 });
  } catch {}
  return base;
}
