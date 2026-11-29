import { NextResponse } from "next/server";
import { paramFeed } from "@/lib/paramWatch";

export const revalidate = 300;

/** Lender and vault-curator parameter changes on HyperEVM recorded by Amphora, newest first (up to 300). */
export async function GET() {
  return NextResponse.json(await paramFeed(), { headers: { "cache-control": "public, s-maxage=300, stale-while-revalidate=600" } });
}
