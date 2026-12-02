/** Shared pieces for generated share images (next/og). */
import { markSvg } from "@/components/Mark";

/** The Strata mark in brand teal, for share images. */
export const MARK = markSvg("#2BC2A6");

export const markDataUri = () => `data:image/svg+xml;base64,${Buffer.from(MARK).toString("base64")}`;

/** One static instance of a Google font as TTF (share images cannot use variable or woff2 files). */
async function gfont(family: string, axes: string) {
  try {
    const css = await (await fetch(`https://fonts.googleapis.com/css2?family=${family}:${axes}`)).text();
    const url = css.match(/src: url\((.+?)\)/)?.[1];
    return url ? await (await fetch(url)).arrayBuffer() : null;
  } catch {
    return null;
  }
}

/**
 * Fonts for share images. "Sans" is Mona Sans (the site's text face). "Serif" is kept as a family name for older
 * callers and now maps to Mona Sans Expanded ExtraBold, the site's display face. "Mono" is Geist Mono for code.
 */
export async function ogFonts() {
  const [s5, s8, d8, m5] = await Promise.all([gfont("Mona+Sans", "wdth,wght@100,500"), gfont("Mona+Sans", "wdth,wght@100,800"), gfont("Mona+Sans", "wdth,wght@125,800"), gfont("Geist+Mono", "wght@500")]);
  const display = d8 ?? s8;
  return [
    ...(s5 ? [{ name: "Sans", data: s5, style: "normal" as const, weight: 500 as const }] : []),
    ...(s8 ? [{ name: "Sans", data: s8, style: "normal" as const, weight: 800 as const }] : []),
    ...(display ? [{ name: "Serif", data: display, style: "normal" as const, weight: 400 as const }, { name: "Serif", data: display, style: "italic" as const, weight: 400 as const }, { name: "Display", data: display, style: "normal" as const, weight: 800 as const }] : []),
    ...(m5 ? [{ name: "Mono", data: m5, style: "normal" as const, weight: 500 as const }] : [])
  ];
}
