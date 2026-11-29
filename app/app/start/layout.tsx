import type { Metadata } from "next";

export const metadata: Metadata = {
  title: { default: "Start here", template: "%s · Amphora" },
  description: "New to Amphora? Get HYPE onto HyperEVM, add the networks, and make your first borrow, stake or hedge in a few guided steps.",
  alternates: { canonical: "/app/start" }
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
