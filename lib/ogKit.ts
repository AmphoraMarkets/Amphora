/** Shared pieces for generated share images (next/og). */
export const MARK = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 146"><defs><linearGradient id="l" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#6AE6CF"/><stop offset="1" stop-color="#0F6E5E"/></linearGradient><clipPath id="c"><path d="M52 38 C36 42 26 56 26 74 C26 96 40 112 60 121 C80 112 94 96 94 74 C94 56 84 42 68 38 Z"/></clipPath></defs><ellipse cx="60" cy="139" rx="28" ry="3.5" fill="#14213D" fill-opacity="0.15"/><path d="M51 22 C37 21 32 34 38 47 M69 22 C83 21 88 34 82 47" fill="none" stroke="#14213D" stroke-width="5" stroke-linecap="round"/><path d="M52 38 C36 42 26 56 26 74 C26 96 40 112 60 121 C80 112 94 96 94 74 C94 56 84 42 68 38 Z" fill="#ffffff" fill-opacity="0.7"/><g clip-path="url(#c)"><rect x="20" y="66" width="80" height="70" fill="url(#l)"/><ellipse cx="60" cy="66" rx="34" ry="4.5" fill="#9AF2E1"/></g><path d="M52 38 C36 42 26 56 26 74 C26 96 40 112 60 121 C80 112 94 96 94 74 C94 56 84 42 68 38 Z" fill="none" stroke="#14213D" stroke-width="3.2"/><path d="M36 58 C31 70 32 86 40 99" fill="none" stroke="#fff" stroke-opacity="0.9" stroke-width="4" stroke-linecap="round"/><path d="M52 16 L68 16 L67 39 L53 39 Z" fill="#fff" stroke="#14213D" stroke-width="3"/><rect x="41" y="8" width="38" height="9" rx="4.5" fill="#14213D"/><path d="M54 120 L66 120 L64 130 L56 130 Z" fill="#14213D"/><rect x="50" y="129" width="20" height="5" rx="2.5" fill="#14213D"/></svg>`;

export const markDataUri = () => `data:image/svg+xml;base64,${Buffer.from(MARK).toString("base64")}`;

async function sans(weight: number, family = "Geist") {
  try {
    const css = await (await fetch(`https://fonts.googleapis.com/css2?family=${family}:wght@${weight}`)).text();
    const url = css.match(/src: url\((.+?)\)/)?.[1];
    return url ? await (await fetch(url)).arrayBuffer() : null;
  } catch {
    return null;
  }
}

/**
 * Fonts for share images. "Serif" is kept as a family name for older callers but now maps to heavy Geist
 * (the site's display face; italic requests render upright like `.serif em`). "Mono" is Geist Mono for labels.
 */
export async function ogFonts() {
  const [s5, s7, s8, m5] = await Promise.all([sans(500), sans(700), sans(800), sans(500, "Geist+Mono")]);
  const display = s7 ?? s8;
  return [
    ...(s5 ? [{ name: "Sans", data: s5, style: "normal" as const, weight: 500 as const }] : []),
    ...(s8 ? [{ name: "Sans", data: s8, style: "normal" as const, weight: 800 as const }] : []),
    ...(display ? [{ name: "Serif", data: display, style: "normal" as const, weight: 400 as const }, { name: "Serif", data: display, style: "italic" as const, weight: 400 as const }] : []),
    ...(m5 ? [{ name: "Mono", data: m5, style: "normal" as const, weight: 500 as const }] : [])
  ];
}
