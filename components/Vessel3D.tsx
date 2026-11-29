"use client";

import { Canvas, useFrame } from "@react-three/fiber";
import { Environment, Lightformer } from "@react-three/drei";
import { Component, Suspense, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import * as THREE from "three";
import { Mark } from "./Mark";

/** Outer profile of the vessel (radius, height), revolved into a lathe. */
const PROFILE: [number, number][] = [
  [0.0, -1.3], [0.3, -1.3], [0.32, -1.24], [0.2, -1.16], [0.14, -1.04],
  [0.3, -0.82], [0.56, -0.5], [0.72, -0.12], [0.74, 0.12], [0.66, 0.42],
  [0.46, 0.66], [0.27, 0.78], [0.22, 0.92], [0.21, 1.12], [0.25, 1.2],
  [0.35, 1.24], [0.36, 1.31], [0.26, 1.33], [0.19, 1.25]
];

function innerProfile(fillY: number) {
  const pts: THREE.Vector2[] = [];
  const inner = PROFILE.slice(3, 11).map(([r, y]) => [r * 0.9, y] as [number, number]);
  pts.push(new THREE.Vector2(0, inner[0][1]));
  for (let i = 0; i < inner.length; i++) {
    const [r, y] = inner[i];
    if (y > fillY) {
      const [r0, y0] = inner[i - 1] ?? inner[0];
      const t = (fillY - y0) / (y - y0 || 1);
      pts.push(new THREE.Vector2(r0 + (r - r0) * t, fillY));
      break;
    }
    pts.push(new THREE.Vector2(r, y));
  }
  pts.push(new THREE.Vector2(0, pts[pts.length - 1].y));
  return pts;
}

function Handle({ side }: { side: 1 | -1 }) {
  const geo = useMemo(() => {
    const c = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.2 * side, 1.08, 0),
      new THREE.Vector3(0.52 * side, 1.12, 0),
      new THREE.Vector3(0.66 * side, 0.86, 0),
      new THREE.Vector3(0.56 * side, 0.52, 0)
    ]);
    return new THREE.TubeGeometry(c, 48, 0.045, 16, false);
  }, [side]);
  return (
    <mesh geometry={geo}>
      <meshPhysicalMaterial color="#1b2b4f" roughness={0.25} metalness={0.3} clearcoat={1} />
    </mesh>
  );
}

function Vessel({ fill, pointer }: { fill: number; pointer: { x: number; y: number } }) {
  const group = useRef<THREE.Group>(null);
  const liquid = useRef<THREE.Group>(null);
  const body = useMemo(() => new THREE.LatheGeometry(PROFILE.map(([r, y]) => new THREE.Vector2(r, y)), 96), []);
  const fillY = -1.0 + Math.max(0.05, Math.min(1, fill)) * 1.42;
  const liquidGeo = useMemo(() => new THREE.LatheGeometry(innerProfile(fillY), 96), [fillY]);
  const surfaceR = useMemo(() => {
    const p = innerProfile(fillY);
    return p[p.length - 2].x;
  }, [fillY]);

  useFrame((state, dt) => {
    const t = state.clock.elapsedTime;
    if (group.current) {
      group.current.rotation.y += dt * 0.25;
      group.current.rotation.x = THREE.MathUtils.lerp(group.current.rotation.x, -pointer.y * 0.25, 0.06);
      group.current.rotation.z = THREE.MathUtils.lerp(group.current.rotation.z, -pointer.x * 0.12, 0.06);
      group.current.position.y = Math.sin(t * 1.1) * 0.06;
    }
    if (liquid.current) {
      liquid.current.rotation.x = Math.sin(t * 1.7) * 0.035;
      liquid.current.rotation.z = Math.cos(t * 1.3) * 0.035;
    }
  });

  return (
    <group ref={group}>
      <mesh geometry={body}>
        <meshPhysicalMaterial
          color="#ffffff"
          transparent
          opacity={0.22}
          roughness={0.04}
          metalness={0}
          clearcoat={1}
          clearcoatRoughness={0.05}
          envMapIntensity={2.2}
          specularIntensity={1}
          ior={1.45}
          side={THREE.DoubleSide}
          depthWrite={false}
        />
      </mesh>
      <mesh geometry={body} scale={[1.002, 1, 1.002]}>
        <meshBasicMaterial color="#9af2e1" transparent opacity={0.08} side={THREE.BackSide} depthWrite={false} />
      </mesh>
      <group ref={liquid}>
        <mesh geometry={liquidGeo}>
          <meshPhysicalMaterial color="#22b39a" roughness={0.12} clearcoat={1} emissive="#0f6e5e" emissiveIntensity={0.25} />
        </mesh>
        <mesh position={[0, fillY + 0.002, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <circleGeometry args={[surfaceR, 64]} />
          <meshPhysicalMaterial color="#9af2e1" roughness={0.1} clearcoat={1} />
        </mesh>
      </group>
      <Handle side={1} />
      <Handle side={-1} />
      <mesh position={[0, 1.3, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[0.3, 0.035, 16, 64]} />
        <meshPhysicalMaterial color="#1b2b4f" roughness={0.25} metalness={0.3} clearcoat={1} />
      </mesh>
      <mesh position={[0, -1.31, 0]}>
        <cylinderGeometry args={[0.32, 0.34, 0.06, 64]} />
        <meshPhysicalMaterial color="#1b2b4f" roughness={0.3} metalness={0.3} />
      </mesh>
    </group>
  );
}

class GLBoundary extends Component<{ fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() { return this.state.failed ? this.props.fallback : this.props.children; }
}

function webglAvailable() {
  if (typeof window === "undefined") return false;
  try {
    const c = document.createElement("canvas");
    return !!(c.getContext("webgl2") || c.getContext("webgl"));
  } catch {
    return false;
  }
}

export default function Vessel3D({ fill = 0.6, size = 420 }: { fill?: number; size?: number }) {
  const [pointer, setPointer] = useState({ x: 0, y: 0 });
  const [ok] = useState(webglAvailable);
  const [camZ] = useState(() => (typeof window !== "undefined" && window.innerWidth < 640 ? 7.2 : 5.2));
  const [visible, setVisible] = useState(true);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current; if (!el) return;
    const io = new IntersectionObserver(([e]) => setVisible(e.isIntersecting), { rootMargin: "100px" });
    io.observe(el);
    const vis = () => setVisible(!document.hidden && el.getBoundingClientRect().bottom > 0);
    document.addEventListener("visibilitychange", vis);
    return () => { io.disconnect(); document.removeEventListener("visibilitychange", vis); };
  }, []);
  const fallback = <div style={{ display: "flex", justifyContent: "center" }}><Mark size={size * 0.55} id="fb" title="Amphora glass vessel" /></div>;
  if (!ok) return fallback;
  return (
    <div
      ref={ref}
      style={{ width: "100%", height: size, touchAction: "pan-y" }}
      onPointerMove={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        setPointer({ x: (e.clientX - r.left) / r.width - 0.5, y: (e.clientY - r.top) / r.height - 0.5 });
      }}
      onPointerLeave={() => setPointer({ x: 0, y: 0 })}
      role="img"
      aria-label="Amphora glass vessel filled with liquidity"
    >
      <GLBoundary fallback={fallback}>
        <Canvas frameloop={visible ? "always" : "never"} dpr={[1, 1.5]} camera={{ position: [0, 0.05, camZ], fov: 38 }} gl={{ alpha: true, antialias: true }}>
          <Suspense fallback={null}>
            <ambientLight intensity={0.9} />
            <directionalLight position={[3, 4, 5]} intensity={1.4} />
            <Vessel fill={fill} pointer={pointer} />
            <Environment resolution={256}>
              <Lightformer form="rect" intensity={3} position={[0, 3, 3]} scale={[6, 2, 1]} color="#ffffff" />
              <Lightformer form="rect" intensity={2.2} position={[-4, 0.5, 1]} scale={[2, 6, 1]} color="#9af2e1" />
              <Lightformer form="rect" intensity={2.2} position={[4, 0.5, 1]} scale={[2, 6, 1]} color="#c9c3ff" />
              <Lightformer form="ring" intensity={1.5} position={[0, -2, -3]} scale={4} color="#ffffff" />
            </Environment>
          </Suspense>
        </Canvas>
      </GLBoundary>
    </div>
  );
}
