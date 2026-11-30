import { ImageResponse } from "next/og";
import { MARK, ogFonts } from "@/lib/ogKit";

export const alt = "Amphora · Credit that knows the market";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default async function OG() {
  const fonts = await ogFonts();
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", position: "relative", fontFamily: "Sans", background: "linear-gradient(135deg, #F7FAFA 0%, #E3F6F1 50%, #ECE9FF 100%)" }}>
        {Array.from({ length: 12 }, (_, i) => (
          <div key={i} style={{ position: "absolute", left: 0, right: 0, top: 470 + i * 14, height: 2, background: `rgba(${92 + i * 3},${200 - i * 5},${214 + i * 2},${0.2 + i * 0.03})`, display: "flex" }} />
        ))}
        <div style={{ display: "flex", flexDirection: "column", padding: "60px 72px", width: 880 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
            <div style={{ display: "flex", fontSize: 34, color: "#0E1B2E", fontWeight: 800, letterSpacing: -1.5 }}>amphora<span style={{ color: "#22B39A" }}>.</span></div>
          </div>
          <div style={{ display: "flex", marginTop: 54, fontFamily: "Mono", fontSize: 20, letterSpacing: 4, color: "#3C4A63", textTransform: "uppercase" }}>Elysium · HyperEVM · Hyperliquid</div>
          <div style={{ display: "flex", flexDirection: "column", marginTop: 14, fontFamily: "Serif", fontSize: 96, lineHeight: 0.98, letterSpacing: -4.5, color: "#0E1B2E" }}>
            <span>Credit that</span>
            <div style={{ display: "flex" }}><span style={{ color: "#1FB5A6", display: "flex", letterSpacing: -4.5, flexShrink: 0 }}>knows</span><span style={{ display: "flex", letterSpacing: -4.5, marginLeft: 4, flexShrink: 0 }}>the market.</span></div>
          </div>
          <div style={{ display: "flex", marginTop: 26, fontSize: 28, color: "#3C4A63" }}>Borrow limits set by real order-book depth.</div>
        </div>
        <div style={{ position: "absolute", right: 70, top: 80, width: 360, height: 440, borderRadius: 999, background: "radial-gradient(circle, rgba(106,230,207,0.5), rgba(201,195,255,0.0) 70%)", display: "flex" }} />
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img alt="" width={250} height={305} src={`data:image/svg+xml;base64,${Buffer.from(MARK).toString("base64")}`} style={{ position: "absolute", right: 80, top: 150 }} />
      </div>
    ),
    { ...size, fonts }
  );
}
