import Image from "next/image";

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
  Pendle: "/logos/pendle.webp",
  Euler: "/logos/euler.webp",
  Elysium: "/logos/kinetiq.webp"
};

/** Partner/asset logo. Falls back to a monogram when no official logo is bundled. */
export function Logo({ name, size = 32 }: { name: string; size?: number }) {
  const src = SRC[name];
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
  return (
    <span style={{ width: size, height: size, borderRadius: "50%", background: "#14213D", color: "#fff", display: "inline-flex", alignItems: "center", justifyContent: "center", fontSize: size * 0.36, fontWeight: 700, flexShrink: 0, boxShadow: "0 0 0 2px #fff" }} aria-hidden>
      {letters}
    </span>
  );
}
