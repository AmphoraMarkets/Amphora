import type { Metadata } from "next";
import BorrowEmbed from "@/components/BorrowEmbed";
import { SITE } from "@/lib/site";

export const metadata: Metadata = { title: "Borrow via Amphora", robots: { index: false } };

/** Embeddable borrow card: best live routes for a pair, and a button that opens Amphora with the borrow prefilled. */
export default async function BorrowEmbedPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const q = await searchParams;
  return <BorrowEmbed site={SITE} theme={q.theme === "dark" ? "dark" : "light"} collateral={q.collateral ?? "HYPE"} borrow={q.borrow ?? "USDC"} amount={q.amount ?? ""} ltv={q.ltv ?? "35"} lock={q.lock === "1"} partner={(q.ref ?? "").slice(0, 40)} />;
}
