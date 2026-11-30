import type { Metadata } from "next";
import { bySlug } from "@/components/docs/content";

export const metadata: Metadata = { title: "Docs", description: "How Amphora works: borrowing, loan tools, automation, earning, the risk engine, API and contracts.", alternates: { canonical: "/docs" } };

export default function DocsHome() { return <>{bySlug("")!.body()}</>; }
