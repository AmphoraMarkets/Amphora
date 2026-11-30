import { NextResponse } from "next/server";
import { DATASETS } from "@/lib/datasets";
import { toCsv } from "@/lib/csv";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** One Data hub set as CSV (default) or JSON (?format=json). CC BY 4.0: credit "Amphora". */
export async function GET(req: Request, { params }: { params: Promise<{ set: string }> }) {
  const id = (await params).set.replace(/\.(csv|json)$/, "");
  const d = DATASETS.find((x) => x.id === id);
  if (!d) return NextResponse.json({ error: "Unknown dataset", sets: DATASETS.map((x) => x.id) }, { status: 404 });
  const rows = await d.rows();
  const json = new URL(req.url).searchParams.get("format") === "json" || (await params).set.endsWith(".json");
  const head = { "cache-control": "public, s-maxage=1800, stale-while-revalidate=3600", "access-control-allow-origin": "*", "x-license": "CC-BY-4.0 (credit: Amphora)" };
  if (json) return NextResponse.json({ dataset: d.id, title: d.title, license: "CC BY 4.0, credit Amphora", columns: d.columns, rows }, { headers: head });
  return new Response("﻿" + toCsv([d.columns, ...rows]), { headers: { ...head, "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="amphora-${d.id}-${new Date().toISOString().slice(0, 10)}.csv"` } });
}
