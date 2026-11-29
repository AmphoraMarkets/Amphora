import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Yearly report",
  description: "A year of your DeFi on Hyperliquid and HyperEVM: perps PnL, fees and funding, lending interest, liquidations and lending actions, as CSV or PDF.",
  alternates: { canonical: "/app/report" }
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
