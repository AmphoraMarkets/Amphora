import type { Metadata } from "next";

export const metadata: Metadata = {
  title: { default: "Markets", template: "%s · Amphora" },
  description: "Live safe LTV, liquidity tier and order-book depth for every major Hyperliquid market.",
  alternates: { canonical: "/app/markets" },
  openGraph: { title: "Markets · Amphora", description: "Live safe LTV, liquidity tier and order-book depth for every major Hyperliquid market." }
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
