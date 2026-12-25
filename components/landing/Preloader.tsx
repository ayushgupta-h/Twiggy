"use client";

import { useEffect, useRef } from "react";
import { gsap, ScrollTrigger } from "@/src/lib/gsap";
import { isAppReady, markAppReady } from "@/src/lib/appReady";

export default function Preloader() {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced || isAppReady()) {
      gsap.set(ref.current, { autoAlpha: 0, display: "none" });
      markAppReady();
      return;
    }

    const ctx = gsap.context(() => {
      const counter = { value: 0 };
      const numEl = ref.current?.querySelector<HTMLElement>(".pre-num");

      const tl = gsap.timeline({
        defaults: { ease: "power2.inOut" },
        onComplete: () => {
          gsap.set(ref.current, { display: "none" });
          ScrollTrigger.refresh();
        },
      });

      tl.from(
        ".pre-letter",
        {
          y: 60,
          opacity: 0,
          scale: 0.85,
          duration: 0.5,
          stagger: 0.05,
          ease: "back.out(1.9)",
        },
        0,
      )
        .from(".pre-eyebrow", { opacity: 0, y: 14, duration: 0.35 }, 0.12)
        .fromTo(".pre-sauce", { height: "0%" }, { height: "82%", duration: 1.1 }, 0.08)
        .fromTo(
          counter,
          { value: 0 },
          {
            value: 100,
            duration: 1.1,
            onUpdate: () => {
              if (numEl) numEl.textContent = `${Math.round(counter.value)}%`;
            },
          },
          0.08,
        )
        .to({}, { duration: 0.18 })
        .to(".pre-inner", { opacity: 0, y: -30, duration: 0.28, ease: "power2.in" }, "-=0.05")
        .to(ref.current, {
          yPercent: -100,
          duration: 0.65,
          ease: "power4.inOut",
          onStart: markAppReady,
        });
    }, ref);

    return () => ctx.revert();
  }, []);

  return (
    <div
      ref={ref}
      className="fixed inset-0 z-[90] overflow-hidden bg-[color:var(--cream)]"
      role="status"
      aria-label="Loading Twiggy Genie"
    >
      <div className="pre-inner absolute inset-0 z-[2] flex flex-col items-center justify-center px-6 text-center">
        <p className="pre-eyebrow body-bold mb-4 text-[11px] tracking-[0.22em] text-[color:var(--orange)]">
          MCP-NATIVE AI FOOD COMMERCE
        </p>
        <p className="pre-word font-display flex overflow-hidden text-[clamp(48px,10vw,132px)] leading-none text-[color:var(--brown)]">
          {"TWIGGY".split("").map((ch, i) => (
            <span key={i} className="pre-letter inline-block whitespace-pre">
              {ch}
            </span>
          ))}
        </p>
        <p className="body-bold mt-6 text-[12px] tracking-[0.3em] text-[color:var(--red)]">
          LOADING <span className="pre-num">0%</span>
        </p>
      </div>

      <div className="pre-sauce absolute bottom-0 left-0 h-[0%] w-full" aria-hidden="true">
        <svg
          viewBox="0 0 1440 80"
          preserveAspectRatio="none"
          className="absolute bottom-full left-0 block h-[40px] w-full"
        >
          {Array.from({ length: 14 }, (_, i) => (
            <circle
              key={i}
              cx={40 + i * 104}
              cy={80 - ((i * 29) % 3) * 4}
              r={34 + ((i * 17) % 3) * 3}
              fill="var(--red)"
            />
          ))}
        </svg>
        <div className="absolute inset-0 bg-[color:var(--red)]" />
      </div>
    </div>
  );
}
