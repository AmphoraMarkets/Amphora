"use client";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";

export type GradeMap = Record<string, { grade: "A" | "B" | "C" | "D"; score: number }>;
const TONE = { A: ["var(--ok-bg)", "var(--ok-fg)"], B: ["#e4eefc", "#1d4fa8"], C: ["var(--warn-bg)", "var(--warn-fg)"], D: ["var(--err-bg)", "var(--err-fg)"] } as const;
/** Rate penalty (percentage points) used by "rate + safety" sorting. */
export const GRADE_PENALTY = { A: 0, B: 0.5, C: 1.5, D: 3 } as const;

export function useGrades() {
  return useQuery({ queryKey: ["grades"], staleTime: 10 * 60_000, queryFn: async () => (await (await fetch("/api/grades?compact=1")).json()) as GradeMap });
}

/** Small A–D safety badge linking to the grades page. */
export function GradeBadge({ g }: { g?: { grade: "A" | "B" | "C" | "D"; score: number } }) {
  if (!g) return null;
  const [bg, fg] = TONE[g.grade];
  return <Link prefetch={false} href="/grades" title={`Safety grade ${g.grade} (score ${g.score}). Tap for the checks behind it.`} className="num" style={{ display: "inline-grid", placeItems: "center", minWidth: 24, height: 24, padding: "0 6px", borderRadius: 7, background: bg, color: fg, fontWeight: 700, fontSize: 12, textDecoration: "none" }}>{g.grade}</Link>;
}
