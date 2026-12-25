"use client";

import { useRef, type ReactNode, type MouseEvent } from "react";
import { gsap } from "@/src/lib/gsap";

export default function TiltCard({
  children,
  className = "",
  max = 7,
  scale = 1.01,
}: {
  children: ReactNode;
  className?: string;
  max?: number;
  scale?: number;
}) {
  const ref = useRef<HTMLDivElement>(null);

  const onMove = (e: MouseEvent<HTMLDivElement>) => {
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const px = (e.clientX - r.left) / r.width - 0.5;
    const py = (e.clientY - r.top) / r.height - 0.5;
    gsap.to(el, {
      rotateY: px * max * 2,
      rotateX: -py * max * 2,
      scale,
      transformPerspective: 900,
      duration: 0.45,
      ease: "power2.out",
    });
  };

  const onLeave = () => {
    gsap.to(ref.current, {
      rotateY: 0,
      rotateX: 0,
      scale: 1,
      duration: 0.7,
      ease: "elastic.out(1, 0.5)",
    });
  };

  return (
    <div
      ref={ref}
      onMouseMove={onMove}
      onMouseLeave={onLeave}
      className={`tilt ${className}`}
    >
      {children}
    </div>
  );
}
