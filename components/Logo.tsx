import Image from "next/image";
import { RemoteLogo } from "./RemoteLogo";

const SRC: Record<string, string> = {
  HyperLend: "/logos/hyperlend.webp",
  HypurrFi: "/logos/hypurrfi.webp",
  Felix: "/logos/felix.webp",
  Morpho: "/logos/morpho.webp",
  Kinetiq: "/logos/kinetiq.webp",
  Hyperliquid: "/logos/hyperliquid.webp",
  HYPE: "/logos/hyperliquid.webp",
  BTC: "/logos/btc.svg",
  ETH: "/logos/eth.svg",
  HyperEVM: "/logos/hyperevm.webp",
  Derive: "/logos/derive.webp",
  Rysk: "/logos/rysk.svg",
  Pendle: "/logos/pendle.webp",
  Euler: "/logos/euler.webp",
  Elysium: "/logos/kinetiq.webp",
  SOL: "/logos/sol.svg",
  NEAR: "/logos/near.svg",
  XMR: "/logos/xmr.svg",
  XRP: "/logos/xrp.svg",
  ZEC: "/logos/zec.svg",
  USDC: "/logos/usdc.svg",
  USDT: "/logos/usdt.svg",
  USDe: "/logos/usde.svg"
};

/** Maps wrapped, staked and bridged variants to the logo of what they hold (USD₮0 → USDT, UBTC → BTC, kHYPE → Kinetiq…). */
export function logoKey(name: string): string | undefined {
  if (SRC[name]) return name;
  const n = name.trim();
  const u = n.toUpperCase();
  if (/(^|\s)PT[-\s]/i.test(n) || /pendle/i.test(n)) return "Pendle";
  // Vault and market names start with who runs them ("Felix USDC V2", "Morpho …").
  for (const k of ["Felix", "Morpho", "HyperLend", "HypurrFi", "Euler", "Kinetiq"]) if (new RegExp(`\\b${k}\\b`, "i").test(n)) return k;
  if (/^EULER/i.test(n)) return "Euler";
  if (u === "KHYPE") return "Kinetiq";
  if (u === "USD₮0" || u === "USDT0" || /USDT$/i.test(n)) return "USDT";
  if (u === "SUSDE" || u === "USDE") return "USDe";
  if (u === "UBTC" || u === "WBTC") return "BTC";
  if (u === "UETH" || u === "WETH") return "ETH";
  if (/HLP$/i.test(n)) return "Hyperliquid";
  if (/HYPE$/i.test(n)) return "HYPE";
  return Object.keys(SRC).find((k) => k.toUpperCase() === u);
}

/** Partner/asset logo. Falls back to a monogram when no official logo is bundled. */
export function Logo({ name, size = 32 }: { name: string; size?: number }) {
  const key = logoKey(name);
  const src = key ? SRC[key] : undefined;
  if (name === "Amphora") {
    return (
      <span style={{ width: size, height: size, borderRadius: "50%", background: "linear-gradient(135deg,#22B39A,#8C82FF)", display: "inline-flex", alignItems: "center", justifyContent: "center", color: "#fff", fontSize: size * 0.42, fontWeight: 700, flexShrink: 0, boxShadow: "0 0 0 2px #fff" }} aria-hidden>
        A
      </span>
    );
  }
  if (src) {
    return <Image src={src} unoptimized={src.endsWith(".svg")} alt={`${name} logo`} width={size} height={size} style={{ borderRadius: "50%", flexShrink: 0, boxShadow: "0 0 0 2px #fff", objectFit: "cover" }} />;
  }
  const letters = name.replace(/[^A-Za-z0-9]/g, "").slice(0, 2).toUpperCase();
  const mono = (
    <span data-logo-missing={name} style={{ width: size, height: size, borderRadius: "50%", background: "#14213D", color: "#fff", display: "inline-flex", alignItems: "center", justifyContent: "center", fontSize: size * 0.36, fontWeight: 700, flexShrink: 0, boxShadow: "0 0 0 2px #fff" }} aria-hidden>
      {letters}
    </span>
  );
  // No bundled logo: ask our logo route (Hyperliquid coin icons, Morpho curator images); keep the monogram if it has none.
  return <RemoteLogo name={name} size={size}>{mono}</RemoteLogo>;
}
