import type { Metadata } from "next";
import { issue } from "@/lib/weekly";
import { StateReport } from "@/components/StateReport";

export const dynamic = "force-dynamic";
export const maxDuration = 60;
export const metadata: Metadata = {
  title: "State of HyperEVM Credit",
  description: "Weekly risk report for lending on HyperEVM: safety grades, bad debt, liquidation cascade, oracle health and lender setting changes.",
  alternates: { canonical: "/state" }
};

export default async function State() {
  const r = await issue().catch(() => null);
  if (!r) return <main style={{ padding: 40 }}>Temporarily unavailable.</main>;
  return <StateReport {...r} />;
}
