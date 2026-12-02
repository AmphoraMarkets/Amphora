import { ImageResponse } from "next/og";
import { ogFonts } from "@/lib/ogKit";
import { markSvg } from "@/components/Mark";

export const alt = "Amphora: borrow anywhere on Hyperliquid, stay clear of liquidation";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

// The home card is the one most shared on X, so it is light: it reads as a bright thumbnail in a dark feed.
export default async function OG() {
  const fonts = await ogFonts();
  const mark = `data:image/svg+xml;base64,${Buffer.from(markSvg("#169A83")).toString("base64")}`;
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", position: "relative", fontFamily: "Sans", background: "#EEF5F1", color: "#0B1A1F" }}>
        {[0, 1, 2].map((i) => (
          <div key={i} style={{ position: "absolute", left: 0, right: 0, bottom: 22 + i * 18, height: 7, display: "flex", background: "#22B39A", opacity: 0.95 - i * 0.3 }} />
        ))}
        <div style={{ display: "flex", flexDirection: "column", padding: "58px 72px", width: 860 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img alt="" width={30} height={44} src={mark} />
            <div style={{ display: "flex", fontFamily: "Display", fontSize: 34, letterSpacing: -1.3 }}>amphora</div>
          </div>
          <div style={{ display: "flex", flexDirection: "column", marginTop: 64, fontFamily: "Display", fontSize: 80, lineHeight: 1, letterSpacing: -3.5 }}>
            <span>Borrow anywhere.</span><span>Stay clear of</span><span>liquidation.</span>
          </div>
          <div style={{ display: "flex", marginTop: 28, fontSize: 30, lineHeight: 1.35, color: "#3E5555", maxWidth: 640 }}>The cheapest loan across HyperEVM, and a keeper that steps in before liquidation.</div>
        </div>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img alt="" width={250} height={362} src={mark} style={{ position: "absolute", right: 96, top: 70 }} />
      </div>
    ),
    { ...size, fonts }
  );
}
