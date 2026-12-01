import { redirect } from "next/navigation";

/** Short link for the daily card: /daily → the share page with today's HyperEVM credit snapshot. */
export default function Daily() { redirect("/s?t=daily"); }
