import { ImageResponse } from "next/og";

export const alt = "Amphora · Credit that knows the market";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

const MARK = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 146"><defs><linearGradient id="l" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#6AE6CF"/><stop offset="1" stop-color="#0F6E5E"/></linearGradient><clipPath id="c"><path d="M52 38 C36 42 26 56 26 74 C26 96 40 112 60 121 C80 112 94 96 94 74 C94 56 84 42 68 38 Z"/></clipPath></defs><ellipse cx="60" cy="139" rx="28" ry="3.5" fill="#14213D" fill-opacity="0.15"/><path d="M51 22 C37 21 32 34 38 47 M69 22 C83 21 88 34 82 47" fill="none" stroke="#14213D" stroke-width="5" stroke-linecap="round"/><path d="M52 38 C36 42 26 56 26 74 C26 96 40 112 60 121 C80 112 94 96 94 74 C94 56 84 42 68 38 Z" fill="#ffffff" fill-opacity="0.7"/><g clip-path="url(#c)"><rect x="20" y="66" width="80" height="70" fill="url(#l)"/><ellipse cx="60" cy="66" rx="34" ry="4.5" fill="#9AF2E1"/></g><path d="M52 38 C36 42 26 56 26 74 C26 96 40 112 60 121 C80 112 94 96 94 74 C94 56 84 42 68 38 Z" fill="none" stroke="#14213D" stroke-width="3.2"/><path d="M36 58 C31 70 32 86 40 99" fill="none" stroke="#fff" stroke-opacity="0.9" stroke-width="4" stroke-linecap="round"/><path d="M52 16 L68 16 L67 39 L53 39 Z" fill="#fff" stroke="#14213D" stroke-width="3"/><rect x="41" y="8" width="38" height="9" rx="4.5" fill="#14213D"/><path d="M54 120 L66 120 L64 130 L56 130 Z" fill="#14213D"/><rect x="50" y="129" width="20" height="5" rx="2.5" fill="#14213D"/></svg>`;

async function serif(italic: boolean) {
  try {
    const css = await (await fetch(`https://fonts.googleapis.com/css2?family=Instrument+Serif:ital@${italic ? 1 : 0}`)).text();
    const url = css.match(/src: url\((.+?)\)/)?.[1];
    return url ? await (await fetch(url)).arrayBuffer() : null;
  } catch {
    return null;
  }
}

export default async function OG() {
  const [reg, ita] = await Promise.all([serif(false), serif(true)]);
  const fonts = [
    ...(reg ? [{ name: "Serif", data: reg, style: "normal" as const, weight: 400 as const }] : []),
    ...(ita ? [{ name: "Serif", data: ita, style: "italic" as const, weight: 400 as const }] : [])
  ];
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", position: "relative", background: "linear-gradient(135deg, #F7FAFA 0%, #E6F7F3 45%, #ECE9FF 100%)" }}>
        {Array.from({ length: 14 }, (_, i) => (
          <div key={i} style={{ position: "absolute", left: 0, right: 0, top: 440 + i * 14, height: 2, background: `rgba(${92 + i * 3},${200 - i * 5},${214 + i * 2},${0.22 + i * 0.03})`, display: "flex" }} />
        ))}
        <div style={{ display: "flex", flexDirection: "column", padding: "64px 72px", gap: 16, width: 780 }}>
          <div style={{ display: "flex", fontSize: 32, color: "#0E1B2E", fontWeight: 700, letterSpacing: -1 }}>amphora<span style={{ color: "#22B39A" }}>.</span></div>
          <div style={{ display: "flex", flexDirection: "column", fontFamily: "Serif", fontSize: 108, lineHeight: 0.92, color: "#0E1B2E" }}>
            <span>Credit that</span>
            <span style={{ display: "flex" }}><span style={{ color: "#1FB5A6", fontStyle: "italic" }}>knows</span>&nbsp;the</span>
            <span>market.</span>
          </div>
          <div style={{ display: "flex", fontSize: 26, color: "#3C4A63" }}>Depth-aware credit and yield on Elysium</div>
        </div>
        <div style={{ position: "absolute", right: 90, top: 90, width: 340, height: 420, borderRadius: 999, background: "radial-gradient(circle, rgba(106,230,207,0.5), rgba(201,195,255,0.0) 70%)", display: "flex" }} />
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img alt="" width={300} height={365} src={`data:image/svg+xml;base64,${Buffer.from(MARK).toString("base64")}`} style={{ position: "absolute", right: 110, top: 120 }} />
      </div>
    ),
    { ...size, fonts }
  );
}
