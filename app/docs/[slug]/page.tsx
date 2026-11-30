import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { DOCS, bySlug } from "@/components/docs/content";

export function generateStaticParams() { return DOCS.filter((d) => d.slug).map((d) => ({ slug: d.slug })); }

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const d = bySlug((await params).slug);
  return d ? { title: `${d.title} · Docs`, description: d.description, alternates: { canonical: `/docs/${d.slug}` } } : {};
}

export default async function DocPage({ params }: { params: Promise<{ slug: string }> }) {
  const d = bySlug((await params).slug);
  if (!d || !d.slug) notFound();
  return <>{d.body()}</>;
}
