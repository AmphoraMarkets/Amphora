"use client";
import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { PageTitle, Skeleton } from "@/components/app/ui";
import SwapPanel from "@/components/app/SwapPanel";

function Inner() {
  const sp = useSearchParams();
  return <SwapPanel from={sp.get("from")} to={sp.get("to")} />;
}

export default function SwapPage() {
  return (
    <div style={{ maxWidth: 480, margin: "0 auto", display: "flex", flexDirection: "column", gap: 16 }}>
      <PageTitle title="Swap" sub="Get the token you need to repay, refinance or stake, without leaving Amphora." />
      <Suspense fallback={<Skeleton h={360} />}><Inner /></Suspense>
    </div>
  );
}
