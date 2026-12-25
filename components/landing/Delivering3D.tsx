"use client";

import { useRef, type ReactNode } from "react";
import { Canvas, useFrame } from "@react-three/fiber";
import { Float, Sparkles } from "@react-three/drei";
import * as THREE from "three";

function GlazedJalebiRing({
  position,
  scale = 1,
}: {
  position: [number, number, number];
  scale?: number;
}) {
  const g = useRef<THREE.Group>(null);
  const sprinkles = useRef<THREE.Group>(null);
  const colors = ["#fff8eb", "#e9ba3f", "#2ea89a", "#a3204e", "#f4e6d0"];

  useFrame((_, dt) => {
    if (g.current) g.current.rotation.z += dt * 0.16;
    if (sprinkles.current) sprinkles.current.rotation.y += dt * 0.3;
  });

  const dots: ReactNode[] = [];
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    const r = 0.55 + (i % 3) * 0.06;
    dots.push(
      <mesh
        key={i}
        position={[Math.cos(a) * r, 0.21, Math.sin(a) * r]}
        rotation={[Math.PI / 2, a, 0]}
      >
        <capsuleGeometry args={[0.028, 0.09, 4, 8]} />
        <meshStandardMaterial color={colors[i % colors.length]} roughness={0.3} />
      </mesh>,
    );
  }

  return (
    <Float speed={1.6} rotationIntensity={0.5} floatIntensity={1.1}>
      <group ref={g} position={position} scale={scale} rotation={[0.7, 0.2, 0]}>
        <mesh>
          <torusGeometry args={[0.55, 0.26, 22, 44]} />
          <meshStandardMaterial color="#e8a43b" roughness={0.55} />
        </mesh>
        <mesh rotation={[Math.PI / 2, 0, 0]} position={[0, 0.1, 0]} scale={[1, 1, 0.8]}>
          <torusGeometry args={[0.55, 0.29, 22, 44]} />
          <meshStandardMaterial color="#f26b3a" roughness={0.32} />
        </mesh>
        <group ref={sprinkles}>{dots}</group>
      </group>
    </Float>
  );
}

function MithaiMacaron({
  position,
  shell = "#f2a0b6",
  scale = 1,
}: {
  position: [number, number, number];
  shell?: string;
  scale?: number;
}) {
  return (
    <Float speed={2} rotationIntensity={0.7} floatIntensity={1.4}>
      <group position={position} scale={scale} rotation={[0.5, 0.3, 0.2]}>
        <mesh scale={[1, 0.5, 1]} position={[0, 0.14, 0]}>
          <sphereGeometry args={[0.42, 24, 18]} />
          <meshStandardMaterial color={shell} roughness={0.48} />
        </mesh>
        <mesh scale={[1, 0.5, 1]} position={[0, -0.14, 0]}>
          <sphereGeometry args={[0.42, 24, 18]} />
          <meshStandardMaterial color={shell} roughness={0.48} />
        </mesh>
        <mesh position={[0, 0, 0]}>
          <cylinderGeometry args={[0.4, 0.4, 0.09, 28]} />
          <meshStandardMaterial color="#fff7ec" roughness={0.6} />
        </mesh>
      </group>
    </Float>
  );
}

function Rig({ children }: { children: ReactNode }) {
  const g = useRef<THREE.Group>(null);
  useFrame(({ pointer }) => {
    if (!g.current) return;
    const sy = typeof window !== "undefined" ? window.scrollY : 0;
    g.current.rotation.y = THREE.MathUtils.lerp(
      g.current.rotation.y,
      pointer.x * 0.2 + (sy - 2400) * 0.0004,
      0.05,
    );
  });
  return <group ref={g}>{children}</group>;
}

export default function Delivering3D() {
  return (
    <div className="pointer-events-none absolute inset-0 z-[3] hidden md:block">
      <Canvas
        camera={{ position: [0, 0, 8], fov: 42 }}
        gl={{ alpha: true, antialias: true }}
        dpr={[1, 1.75]}
        style={{ background: "transparent" }}
      >
        <ambientLight intensity={0.9} />
        <directionalLight position={[4, 6, 6]} intensity={1.4} />
        <directionalLight position={[-5, 2, 4]} intensity={0.5} color="#ffd9a0" />
        <Rig>
          <GlazedJalebiRing position={[3.8, 1.4, 0]} scale={1.05} />
          <MithaiMacaron position={[-3.8, 1.6, 0]} shell="#f2a0b6" scale={1.1} />
          <MithaiMacaron position={[-3.4, -1.5, 0.4]} shell="#7fd1c5" scale={0.9} />
          <GlazedJalebiRing position={[3.4, -1.8, 0.5]} scale={0.7} />
          <Sparkles count={42} scale={[11, 7, 4]} size={2.4} speed={0.4} color="#ffe9b8" />
        </Rig>
      </Canvas>
    </div>
  );
}
