import type { Metadata } from "next";

export const metadata: Metadata = {
  title: { default: "Swap", template: "%s · Amphora" },
  description: "Swap HYPE, kHYPE, USDC, USDT0, feUSD, UBTC and UETH on HyperEVM at the best aggregated route.",
  alternates: { canonical: "/app/swap" }
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
