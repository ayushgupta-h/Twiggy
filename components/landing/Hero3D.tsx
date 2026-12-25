"use client";

import { useRef, useMemo, type ReactNode } from "react";
import { Canvas, useFrame } from "@react-three/fiber";
import { RoundedBox, Sparkles } from "@react-three/drei";
import * as THREE from "three";

/* ---------------- procedural Indian snack models ---------------- */

function MeduVada({
  position,
  scale = 1,
}: {
  position: [number, number, number];
  scale?: number;
}) {
  const g = useRef<THREE.Group>(null);
  const flecks = useMemo(() => {
    const arr: { pos: [number, number, number]; rot: number; color: string }[] = [];
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      arr.push({
        pos: [Math.cos(a) * 0.38, Math.sin(a) * 0.38, 0.14],
        rot: a,
        color: i % 2 === 0 ? "#2e5e2e" : "#d9341d",
      });
    }
    return arr;
  }, []);

  useFrame((_, dt) => {
    if (g.current) g.current.rotation.y += dt * 0.25;
  });

  return (
    <group ref={g} position={position} scale={scale} rotation={[1.05, 0.35, 0]}>
      <mesh>
        <torusGeometry args={[0.38, 0.17, 18, 40]} />
        <meshStandardMaterial color="#d4892c" roughness={0.62} />
      </mesh>
      <mesh>
        <torusGeometry args={[0.39, 0.08, 12, 32]} />
        <meshStandardMaterial color="#b96d1b" roughness={0.7} />
      </mesh>
      {flecks.map((f, i) => (
        <mesh key={i} position={f.pos} rotation={[0, 0, f.rot]}>
          <boxGeometry args={[0.055, 0.03, 0.02]} />
          <meshStandardMaterial color={f.color} roughness={0.5} />
        </mesh>
      ))}
    </group>
  );
}

function PaneerSkewer({
  position,
  scale = 1,
}: {
  position: [number, number, number];
  scale?: number;
}) {
  const g = useRef<THREE.Group>(null);
  useFrame(({ clock }) => {
    if (g.current) {
      g.current.rotation.z = 0.38 + Math.sin(clock.elapsedTime * 0.75) * 0.06;
      g.current.rotation.y = Math.sin(clock.elapsedTime * 0.45) * 0.2;
    }
  });

  return (
    <group ref={g} position={position} scale={scale}>
      {/* wooden seekh stick */}
      <mesh rotation={[0, 0, 0]}>
        <cylinderGeometry args={[0.026, 0.022, 2.05, 10]} />
        <meshStandardMaterial color="#b67d47" roughness={0.65} />
      </mesh>
      {/* charred saffron paneer cubes & pepper slices */}
      <RoundedBox args={[0.36, 0.28, 0.36]} radius={0.05} smoothness={3} position={[0, 0.52, 0]}>
        <meshStandardMaterial color="#f0a23b" roughness={0.48} />
      </RoundedBox>
      <RoundedBox args={[0.4, 0.08, 0.34]} radius={0.03} smoothness={2} position={[0, 0.26, 0]}>
        <meshStandardMaterial color="#2f7d32" roughness={0.45} />
      </RoundedBox>
      <RoundedBox args={[0.38, 0.3, 0.36]} radius={0.05} smoothness={3} position={[0, 0, 0]}>
        <meshStandardMaterial color="#e4622b" roughness={0.46} />
      </RoundedBox>
      <RoundedBox args={[0.4, 0.08, 0.34]} radius={0.03} smoothness={2} position={[0, -0.26, 0]}>
        <meshStandardMaterial color="#c82319" roughness={0.44} />
      </RoundedBox>
      <RoundedBox args={[0.36, 0.28, 0.36]} radius={0.05} smoothness={3} position={[0, -0.52, 0]}>
        <meshStandardMaterial color="#f5b841" roughness={0.48} />
      </RoundedBox>
    </group>
  );
}

function SpiceKatori({
  position,
  scale = 1,
}: {
  position: [number, number, number];
  scale?: number;
}) {
  const g = useRef<THREE.Group>(null);
  const pearls = useMemo(() => {
    const arr: { pos: [number, number, number]; color: string }[] = [];
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 2;
      const r = i % 2 === 0 ? 0.14 : 0.06;
      arr.push({
        pos: [Math.cos(a) * r, 0.16 + (i % 3) * 0.04, Math.sin(a) * r],
        color: i % 3 === 0 ? "#e31c1c" : "#e9ba3f",
      });
    }
    return arr;
  }, []);

  useFrame((_, dt) => {
    if (g.current) g.current.rotation.y += dt * 0.28;
  });

  return (
    <group ref={g} position={position} scale={scale}>
      <mesh>
        <cylinderGeometry args={[0.32, 0.22, 0.28, 28]} />
        <meshStandardMaterial color="#b85a27" metalness={0.55} roughness={0.35} />
      </mesh>
      <mesh position={[0, 0.12, 0]}>
        <cylinderGeometry args={[0.27, 0.26, 0.06, 24]} />
        <meshStandardMaterial color="#fff1dc" roughness={0.68} />
      </mesh>
      {pearls.map((p, i) => (
        <mesh key={i} position={p.pos}>
          <sphereGeometry args={[0.052, 12, 12]} />
          <meshStandardMaterial color={p.color} roughness={0.28} />
        </mesh>
      ))}
    </group>
  );
}

function MasalaSticks({ position }: { position: [number, number, number] }) {
  const g = useRef<THREE.Group>(null);
  useFrame(({ clock }) => {
    if (g.current) {
      g.current.rotation.x = 0.35 + Math.sin(clock.elapsedTime * 0.6) * 0.08;
      g.current.rotation.z = -0.32 + Math.cos(clock.elapsedTime * 0.5) * 0.06;
    }
  });
  return (
    <group ref={g} position={position}>
      <mesh rotation={[0, 0, 0.12]}>
        <cylinderGeometry args={[0.048, 0.042, 1.85, 12]} />
        <meshStandardMaterial color="#7c3d0f" roughness={0.72} />
      </mesh>
      <mesh position={[0.18, 0.04, 0.03]} rotation={[0, 0.05, 0.2]}>
        <cylinderGeometry args={[0.044, 0.038, 1.75, 12]} />
        <meshStandardMaterial color="#9c4e18" roughness={0.68} />
      </mesh>
    </group>
  );
}

/* ---------------- scene controller: pointer + scroll driven ---------------- */

function Rig({ children }: { children: ReactNode }) {
  const g = useRef<THREE.Group>(null);
  useFrame(({ pointer, clock }) => {
    if (!g.current) return;
    const sy = typeof window !== "undefined" ? window.scrollY : 0;
    const t = clock.elapsedTime;
    g.current.rotation.y = THREE.MathUtils.lerp(
      g.current.rotation.y,
      pointer.x * 0.09 + sy * 0.0007,
      0.05,
    );
    g.current.rotation.x = THREE.MathUtils.lerp(
      g.current.rotation.x,
      pointer.y * 0.06,
      0.05,
    );
    g.current.position.y = Math.sin(t * 0.5) * 0.12 + sy * 0.0005;
  });
  return <group ref={g}>{children}</group>;
}

export default function Hero3D() {
  return (
    <div className="pointer-events-none absolute inset-0 z-[7] hidden md:block">
      <Canvas
        camera={{ position: [0, 0, 7.5], fov: 42 }}
        gl={{ alpha: true, antialias: true }}
        dpr={[1, 1.75]}
        style={{ background: "transparent" }}
      >
        <ambientLight intensity={0.85} />
        <directionalLight position={[4, 6, 6]} intensity={1.5} />
        <directionalLight position={[-5, -3, 4]} intensity={0.45} color="#ffd9a0" />
        <Rig>
          <MeduVada position={[-4.75, 1.55, -0.4]} scale={1.0} />
          <PaneerSkewer position={[4.25, -1.25, -0.4]} scale={0.92} />
          <SpiceKatori position={[-4.55, -1.35, 0.5]} scale={0.9} />
          <MasalaSticks position={[4.25, 1.4, -1.1]} />
          <MeduVada position={[4.45, -2.25, 0.4]} scale={0.68} />
          <Sparkles count={36} scale={[11, 6.5, 4]} size={2.6} speed={0.35} color="#e9ba3f" />
        </Rig>
      </Canvas>
    </div>
  );
}
