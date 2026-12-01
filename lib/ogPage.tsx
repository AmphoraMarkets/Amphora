import { ImageResponse } from "next/og";
import { MARK, ogFonts } from "@/lib/ogKit";

export const OG_SIZE = { width: 1200, height: 630 };

/**
 * Share image for a single page, in the site's look: mono eyebrow, heavy Geist headline (with an optional teal
 * word), and an optional live number on the right. Each page passes its own words and figure.
 */
export async function pageImage(o: { eyebrow: string; title: string; accent?: string; sub?: string; stat?: string; statLabel?: string; tone?: "light" | "dark" }) {
  const fonts = await ogFonts();
  const dark = o.tone === "dark";
  const ink = dark ? "#FFFFFF" : "#0E1B2E", soft = dark ? "#9FB3C8" : "#3C4A63", teal = dark ? "#5FD4C0" : "#1FB5A6";
  const words = o.title.split(" ");
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", position: "relative", fontFamily: "Sans", color: ink, background: dark ? "radial-gradient(120% 90% at 75% 15%, #1d3a52 0%, #0E1B2E 60%)" : "linear-gradient(135deg, #F7FAFA 0%, #E3F6F1 50%, #ECE9FF 100%)" }}>
        {Array.from({ length: 10 }, (_, i) => (
          <div key={i} style={{ position: "absolute", left: 0, right: 0, top: 500 + i * 13, height: 2, display: "flex", background: dark ? `rgba(106,230,207,${0.06 + i * 0.03})` : `rgba(${92 + i * 3},${200 - i * 5},${214 + i * 2},${0.18 + i * 0.03})` }} />
        ))}
        <div style={{ display: "flex", flexDirection: "column", padding: "56px 72px", width: o.stat ? 760 : 1060 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img alt="" width={30} height={37} src={`data:image/svg+xml;base64,${Buffer.from(MARK).toString("base64")}`} />
            <div style={{ display: "flex", fontSize: 30, fontWeight: 800, letterSpacing: -1.2 }}>amphora<span style={{ color: teal }}>.</span></div>
          </div>
          <div style={{ display: "flex", marginTop: 64, fontFamily: "Mono", fontSize: 20, letterSpacing: 4, color: soft, textTransform: "uppercase" }}>{o.eyebrow}</div>
          <div style={{ display: "flex", flexWrap: "wrap", marginTop: 14, fontFamily: "Serif", fontSize: o.title.length > 26 ? 78 : 92, lineHeight: 1, letterSpacing: -4 }}>
            {words.map((w, i) => (
              <span key={i} style={{ display: "flex", flexShrink: 0, marginRight: 22, color: o.accent && w.replace(/[.,]/g, "") === o.accent ? teal : ink }}>{w}</span>
            ))}
          </div>
          {o.sub && <div style={{ display: "flex", marginTop: 24, fontSize: 27, color: soft, maxWidth: 680 }}>{o.sub}</div>}
        </div>
        {o.stat && (
          <div style={{ position: "absolute", right: 72, top: 150, width: 330, display: "flex", flexDirection: "column", padding: "28px 30px", borderRadius: 28, background: dark ? "rgba(255,255,255,0.06)" : "rgba(255,255,255,0.8)", border: dark ? "1px solid rgba(255,255,255,0.12)" : "1px solid rgba(20,33,61,0.08)" }}>
            <div style={{ display: "flex", fontFamily: "Serif", fontSize: o.stat.length > 5 ? 84 : 104, letterSpacing: -4, lineHeight: 1, color: teal }}>{o.stat}</div>
            {o.statLabel && <div style={{ display: "flex", marginTop: 14, fontFamily: "Mono", fontSize: 18, letterSpacing: 3, textTransform: "uppercase", color: soft }}>{o.statLabel}</div>}
          </div>
        )}
      </div>
    ),
    { ...OG_SIZE, fonts }
  );
}
