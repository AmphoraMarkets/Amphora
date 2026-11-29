import type { Metadata } from "next";

export const metadata: Metadata = {
  title: { default: "Earn", template: "%s · Amphora" },
  description: "Delta-neutral HYPE funding strategies and the best supply rates across the Hyperliquid stack, non-custodial.",
  alternates: { canonical: "/app/earn" },
  openGraph: { title: "Earn · Amphora", description: "Delta-neutral HYPE funding strategies and the best supply rates across the Hyperliquid stack, non-custodial." }
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
