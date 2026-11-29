import type { Metadata } from "next";

export const metadata: Metadata = {
  title: { default: "Watch a wallet", template: "%s · Amphora" },
  description: "See any HyperEVM wallet's loans, health factors, net interest and a price-drop stress test, read-only.",
  alternates: { canonical: "/app/watch" }
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
