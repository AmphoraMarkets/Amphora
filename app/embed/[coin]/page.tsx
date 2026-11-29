import type { Metadata } from "next";
import { notFound } from "next/navigation";
import EmbedCard from "@/components/EmbedCard";
import { loadCoin } from "@/lib/riskdata";
import { SITE } from "@/lib/site";

export const revalidate = 15;
export const metadata: Metadata = { title: "Amphora safe LTV widget", robots: { index: false } };

export default async function Embed({ params, searchParams }: { params: Promise<{ coin: string }>; searchParams: Promise<{ theme?: string }> }) {
  const coin = decodeURIComponent((await params).coin).toUpperCase();
  const theme = (await searchParams).theme === "dark" ? "dark" : "light";
  const r = await loadCoin(coin).catch(() => null);
  if (!r) notFound();
  return <EmbedCard initial={r} theme={theme} site={SITE} />;
}
