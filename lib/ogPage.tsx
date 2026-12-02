import { ImageResponse } from "next/og";
import { MARK, ogFonts } from "@/lib/ogKit";

export const OG_SIZE = { width: 1200, height: 630 };

/**
 * Share image for a single page, in the site's look: dark ground, the Strata mark and wordmark, a quiet sentence-case
 * eyebrow, a Mona Sans Expanded headline and an optional live number on the right. Three teal bars along the bottom
 * echo the mark's depth bands. Each page passes its own words and figure.
 */
export async function pageImage(o: { eyebrow: string; title: string; accent?: string; sub?: string; stat?: string; statLabel?: string; tone?: "light" | "dark" }) {
  const fonts = await ogFonts();
  const ink = "#EEF3F0", soft = "#93A6A6", teal = "#2BC2A6";
  const eyebrow = o.eyebrow.charAt(0).toUpperCase() + o.eyebrow.slice(1);
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", position: "relative", fontFamily: "Sans", color: ink, background: "#0A1015" }}>
        <div style={{ position: "absolute", right: -120, top: -160, width: 620, height: 620, borderRadius: 620, display: "flex", background: "radial-gradient(circle, rgba(43,194,166,0.16) 0%, rgba(43,194,166,0) 70%)" }} />
        {[0, 1, 2].map((i) => (
          <div key={i} style={{ position: "absolute", left: 0, right: 0, bottom: 34 + i * 22, height: 8, display: "flex", background: teal, opacity: 0.9 - i * 0.3 }} />
        ))}
        <div style={{ display: "flex", flexDirection: "column", padding: "58px 72px", width: o.stat ? 760 : 1060 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img alt="" width={28} height={41} src={`data:image/svg+xml;base64,${Buffer.from(MARK).toString("base64")}`} />
            <div style={{ display: "flex", fontFamily: "Display", fontSize: 32, letterSpacing: -1.2 }}>amphora</div>
          </div>
          <div style={{ display: "flex", marginTop: 70, fontSize: 26, color: soft }}>{eyebrow}</div>
          <div style={{ display: "flex", marginTop: 12, fontFamily: "Display", fontSize: o.title.length > 26 ? 70 : 84, lineHeight: 1.02, letterSpacing: -3 }}>{o.title}</div>
          {o.sub && <div style={{ display: "flex", marginTop: 24, fontSize: 27, lineHeight: 1.35, color: soft, maxWidth: 680 }}>{o.sub}</div>}
        </div>
        {o.stat && (
          <div style={{ position: "absolute", right: 72, top: 170, width: 330, display: "flex", flexDirection: "column", padding: "28px 30px", borderRadius: 24, background: "#111A21", border: "1px solid #1E2A33" }}>
            <div style={{ display: "flex", fontFamily: "Display", fontSize: o.stat.length > 4 ? 70 : 96, letterSpacing: -3, lineHeight: 1, color: ink }}>{o.stat}</div>
            {o.statLabel && <div style={{ display: "flex", marginTop: 14, fontSize: 22, color: soft }}>{o.statLabel.charAt(0).toUpperCase() + o.statLabel.slice(1)}</div>}
          </div>
        )}
      </div>
    ),
    { ...OG_SIZE, fonts }
  );
}
