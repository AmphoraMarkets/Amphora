import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { issue } from "@/lib/weekly";
import { StateReport } from "@/components/StateReport";

export const revalidate = 3600;
export const maxDuration = 60;

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const id = (await params).id;
  return { title: `State of HyperEVM Credit · ${id}`, description: `Amphora's weekly HyperEVM lending risk report for ${id}.`, alternates: { canonical: `/state/${id}` } };
}

export default async function Issue({ params }: { params: Promise<{ id: string }> }) {
  const id = (await params).id;
  if (!/^\d{4}-W\d{2}$/.test(id)) notFound();
  const r = await issue(id).catch(() => null);
  if (!r) notFound();
  return <StateReport {...r} />;
}
