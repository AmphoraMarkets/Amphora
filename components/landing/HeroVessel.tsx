"use client";
import dynamic from "next/dynamic";
import { Mark } from "../Mark";

const Vessel3D = dynamic(() => import("../Vessel3D"), {
  ssr: false,
  loading: () => <div style={{ display: "flex", justifyContent: "center", alignItems: "center", height: "100%" }}><Mark size={200} id="ld" /></div>
});

export default function HeroVessel({ size = 480, fill = 0.62 }: { size?: number; fill?: number }) {
  return <Vessel3D size={size} fill={fill} />;
}
