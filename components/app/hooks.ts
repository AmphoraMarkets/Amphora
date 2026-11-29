"use client";
import { useQuery } from "@tanstack/react-query";
import type { RiskRow } from "@/lib/risk";
import type { Quote } from "@/lib/rates";

export function useRisk() {
  return useQuery({
    queryKey: ["risk"],
    queryFn: async () => {
      const r = await fetch("/api/risk");
      if (!r.ok) throw new Error("risk");
      return (await r.json()) as { assets: RiskRow[]; updatedAt: number };
    },
    refetchInterval: 15_000
  });
}

export function useRates(collateral: string, borrow: string) {
  return useQuery({
    queryKey: ["rates", collateral, borrow],
    queryFn: async () => {
      const r = await fetch(`/api/rates?collateral=${collateral}&borrow=${borrow}`);
      if (!r.ok) throw new Error("rates");
      return (await r.json()) as { quotes: Quote[]; supply: { lender: { name: string }; symbol: string; apy: number; tvlUsd: number }[]; updatedAt: number };
    },
    refetchInterval: 120_000
  });
}
