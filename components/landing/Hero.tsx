"use client";

import dynamic from "next/dynamic";
import { useEffect, useRef } from "react";
import { ShieldCheck } from "lucide-react";
import { gsap, ScrollTrigger } from "@/src/lib/gsap";
import { onAppReady } from "@/src/lib/appReady";
import { TWIGGY_HERO_DISH } from "@/src/data/twiggy-landing-data";
import type { ClientUser } from "@/components/auth-profile-modal";
import Navbar from "./Navbar";
import { Sparkle } from "./Sparkle";
import Ticker from "./Ticker";

const Hero3D = dynamic(() => import("./Hero3D"), { ssr: false });

export default function Hero({
  user,
  onOpenAuth,
  onLogout,
}: {
  user: ClientUser | null;
  onOpenAuth: (prompt?: string) => void;
  onLogout: () => void;
}) {
  const ref = useRef<HTMLElement>(null);

  useEffect(() => {
    const cleanups: (() => void)[] = [];
    const ctx = gsap.context(() => {
      /* ---- load-in timeline (gated on preloader wipe; uses y px, not yPercent) ---- */
      const tl = gsap.timeline({
        defaults: { ease: "power3.out" },
        paused: true,
      });

      tl.from(".hero-blob", { opacity: 0, scale: 0.9, duration: 0.9, stagger: 0.1 })
        .from(".hero-eyebrow", { y: 24, opacity: 0, duration: 0.5 }, "-=0.5")
        .from(".hero-line-1", { y: 140, duration: 0.8, ease: "power4.out" }, "-=0.3")
        .from(".hero-line-2", { y: 140, duration: 0.8, ease: "power4.out" }, "-=0.6")
        .from(".hero-line-3", { y: 140, duration: 0.8, ease: "power4.out" }, "-=0.6")
        .from(
          ".hero-circle",
          { scale: 0.55, opacity: 0, duration: 0.8, ease: "back.out(1.6)" },
          "-=0.55",
        )
        .from(".hero-ring", { scale: 0.7, opacity: 0, duration: 0.7 }, "-=0.55")
        .from(
          ".hero-dish",
          { y: 90, scale: 0.86, opacity: 0, rotation: -6, duration: 0.85, ease: "back.out(1.5)" },
          "-=0.58",
        )
        .from(
          ".hero-caption",
          { y: 26, opacity: 0, scale: 0.9, duration: 0.55, ease: "back.out(1.8)" },
          "-=0.4",
        )
        .from(
          ".hero-badge-l, .hero-badge-r",
          { scale: 0.5, opacity: 0, duration: 0.6, ease: "back.out(2.2)", stagger: 0.12 },
          "-=0.45",
        )
        .from(
          ".hero-copy, .hero-social",
          { y: 34, opacity: 0, duration: 0.65, stagger: 0.1 },
          "-=0.5",
        )
        .from(".hero-ticker", { yPercent: 80, opacity: 0, duration: 0.8 }, "-=0.6")
        .from(
          ".hero-sparkle",
          { scale: 0, opacity: 0, stagger: 0.1, duration: 0.5, ease: "back.out(3)" },
          "-=0.5",
        );

      const off = onAppReady(() => tl.play());
      const fallback = window.setTimeout(() => tl.play(), 2600);
      cleanups.push(() => {
        off();
        window.clearTimeout(fallback);
      });

      /* ---- scroll parallax (uses yPercent on separate wrappers — zero conflict with load-ins) ---- */
      gsap.to(".hero-parallax-1", {
        yPercent: -55,
        ease: "none",
        scrollTrigger: { trigger: ref.current, start: "top top", end: "60% top", scrub: true },
      });
      gsap.to(".hero-parallax-2", {
        yPercent: -34,
        ease: "none",
        scrollTrigger: { trigger: ref.current, start: "top top", end: "60% top", scrub: true },
      });
      gsap.to(".hero-dish-parallax", {
        yPercent: -14,
        ease: "none",
        scrollTrigger: { trigger: ref.current, start: "top top", end: "bottom top", scrub: true },
      });
      gsap.to(".hero-circle-parallax", {
        yPercent: -26,
        ease: "none",
        scrollTrigger: { trigger: ref.current, start: "top top", end: "bottom top", scrub: true },
      });
      gsap.to(".hero-badge-l-parallax", {
        yPercent: -115,
        rotation: -14,
        ease: "none",
        scrollTrigger: { trigger: ref.current, start: "top top", end: "60% top", scrub: true },
      });
      gsap.to(".hero-badge-r-parallax", {
        yPercent: -115,
        rotation: 12,
        ease: "none",
        scrollTrigger: { trigger: ref.current, start: "top top", end: "60% top", scrub: true },
      });
      gsap.to(".hero-copy-parallax", {
        yPercent: -22,
        ease: "none",
        scrollTrigger: { trigger: ref.current, start: "top top", end: "45% top", scrub: true },
      });

      ScrollTrigger.refresh();
    }, ref);

    return () => {
      cleanups.forEach((fn) => fn());
      ctx.revert();
    };
  }, []);

  return (
    <section id="top" ref={ref} className="relative overflow-hidden bg-[color:var(--cream)]">
      <div className="relative flex min-h-[92svh] flex-col">
        <Navbar user={user} onOpenAuth={onOpenAuth} onLogout={onLogout} />

        {/* organic background blobs */}
        <svg
          className="hero-blob pointer-events-none absolute left-[-8%] top-[16%] w-[36%] opacity-70"
          viewBox="0 0 300 240"
          fill="none"
          aria-hidden="true"
        >
          <path
            d="M18 150 C-8 100 40 42 105 58 C150 68 160 30 210 42 C275 58 292 130 250 170 C205 212 150 180 110 196 C70 212 40 190 18 150 Z"
            fill="var(--blob)"
          />
        </svg>
        <svg
          className="hero-blob pointer-events-none absolute bottom-[30%] left-[34%] w-[20%] opacity-50"
          viewBox="0 0 240 200"
          fill="none"
          aria-hidden="true"
        >
          <path
            d="M20 120 C0 70 60 20 120 40 C180 60 230 40 226 100 C222 160 160 180 110 160 C60 140 40 160 20 120 Z"
            fill="var(--blob)"
          />
        </svg>

        {/* asymmetric split */}
        <div className="relative z-[4] mx-auto grid w-full max-w-[1240px] flex-1 items-center gap-8 px-5 pb-10 pt-6 md:grid-cols-[1.08fr_0.92fr] md:gap-6 md:px-10">
          {/* ---- left: stacked Fraunces headline + copy ---- */}
          <div className="relative">
            <p className="hero-eyebrow body-bold flex items-center gap-2 text-[11px] tracking-[0.18em] text-[color:var(--orange)] md:text-[11.5px]">
              <Sparkle size={13} color="var(--orange)" />
              MCP-NATIVE AI FOOD COMMERCE
            </p>
            <h1 className="mt-3 leading-[0.92]">
              <span className="hero-parallax-1 block overflow-hidden pb-1">
                <span className="hero-line-1 font-display block text-[clamp(48px,7.4vw,106px)] text-[color:var(--brown)]">
                  CRAVE IT
                </span>
              </span>
              <span className="hero-parallax-1 block overflow-hidden pb-1">
                <span className="hero-line-2 font-display block text-[clamp(48px,7.4vw,106px)] text-[color:var(--brown)]">
                  GENIE
                </span>
              </span>
              <span className="hero-parallax-2 block overflow-hidden pb-2">
                <span className="hero-line-3 sticker font-display block text-[clamp(48px,7.4vw,106px)]">
                  DELIVERS
                </span>
              </span>
            </h1>

            <div className="hero-copy-parallax">
              <div className="hero-copy mt-5 max-w-[450px]">
                <p className="body-bold text-[13.5px] leading-[1.65] text-[color:var(--brown)]">
                  Ask in English, Hinglish, or voice. Twiggy Genie searches 120 Indian kitchens and
                  3,000 dishes through a stateless MCP server with code-level diet, allergen, and
                  budget firewalls.
                </p>
                <div className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-3">
                  <button
                    type="button"
                    className="btn-pill"
                    onClick={() => onOpenAuth()}
                  >
                    {user ? "OPEN GENIE" : "ORDER WITH GENIE"}
                  </button>
                  <div className="hero-social flex items-center gap-2.5">
                    <span className="flex items-center -space-x-2" aria-hidden="true">
                      <span className="grid h-8 w-8 place-items-center rounded-full border-2 border-[color:var(--cream)] bg-[color:var(--orange)] text-[10px] font-black text-white">
                        BLR
                      </span>
                      <span className="grid h-8 w-8 place-items-center rounded-full border-2 border-[color:var(--cream)] bg-[color:var(--wine)] text-[10px] font-black text-white">
                        HYD
                      </span>
                      <span className="grid h-8 w-8 place-items-center rounded-full border-2 border-[color:var(--cream)] bg-[color:var(--teal)] text-[10px] font-black text-white">
                        BOM
                      </span>
                    </span>
                    <p className="body-bold text-[11px] tracking-[0.12em] text-[color:var(--brown)]">
                      3,000 DISHES · 120 KITCHENS
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* ---- right: bespoke Indian dish plate inside red disc + dashed orbit ring ---- */}
          <div className="hero-stage relative flex h-[360px] items-center justify-center sm:h-[420px] md:h-[540px]">
            <div className="hero-circle-parallax pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2">
              <div className="hero-circle h-[300px] w-[300px] rounded-full bg-[color:var(--red)] sm:h-[360px] sm:w-[360px] md:h-[470px] md:w-[470px]" />
            </div>
            <div className="hero-ring pointer-events-none absolute left-1/2 top-1/2 h-[340px] w-[340px] -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-dashed border-[rgba(61,36,21,0.28)] sm:h-[404px] sm:w-[404px] md:h-[526px] md:w-[526px]" />

            <div className="hero-dish-parallax relative z-[5] flex flex-col items-center">
              <div className="hero-dish relative h-[240px] w-[240px] overflow-hidden rounded-full border-[6px] border-[color:var(--cream)] bg-[color:var(--cream-soft)] shadow-[0_24px_54px_rgba(61,36,21,0.38)] sm:h-[290px] sm:w-[290px] md:h-[360px] md:w-[360px]">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={TWIGGY_HERO_DISH.image}
                  alt={TWIGGY_HERO_DISH.alt}
                  className="h-full w-full select-none object-cover"
                />
              </div>

              <div className="hero-caption -mt-6 flex items-center gap-2 rounded-full border-2 border-[color:var(--brown)] bg-[color:var(--cream-soft)] px-4 py-2 shadow-[0_10px_24px_rgba(61,36,21,0.22)]">
                <ShieldCheck className="h-4 w-4 shrink-0 text-[color:var(--teal)]" aria-hidden="true" />
                <div className="leading-tight">
                  <p className="font-display text-[11px] tracking-[0.06em] text-[color:var(--brown)] sm:text-[12px]">
                    {TWIGGY_HERO_DISH.name}
                  </p>
                  <p className="body-bold text-[10px] tracking-[0.12em] text-[color:var(--rust)]">
                    {TWIGGY_HERO_DISH.meta}
                  </p>
                </div>
              </div>
            </div>

            {/* starburst badge top-left */}
            <div className="hero-badge-l-parallax pointer-events-none absolute left-[2%] top-[4%] z-[6] hidden sm:block md:left-[0%] md:top-[6%]">
              <div className="hero-badge-l relative grid place-items-center">
                <svg width="96" height="96" viewBox="0 0 100 100" aria-hidden="true">
                  <path
                    d="M50 2 L59 15 L74 8 L76 24 L92 24 L86 39 L99 47 L86 55 L92 70 L76 71 L74 87 L59 80 L50 94 L41 80 L26 87 L24 71 L8 70 L14 55 L1 47 L14 39 L8 24 L24 24 L26 8 L41 15 Z"
                    fill="var(--orange)"
                  />
                </svg>
                <span className="font-display absolute rotate-[-8deg] text-center text-[13px] leading-[1.05] text-white">
                  FROM
                  <br />
                  ₹99
                </span>
              </div>
            </div>

            {/* maroon badge right */}
            <div className="hero-badge-r-parallax pointer-events-none absolute right-[0%] top-[22%] z-[6] hidden sm:block md:right-[-2%] md:top-[20%]">
              <div className="hero-badge-r">
                <span className="font-display inline-block rotate-[6deg] rounded-[14px] bg-[color:var(--maroon)] px-4 py-2 text-[13px] text-white shadow-[0_10px_22px_rgba(61,36,21,0.25)] md:px-5 md:py-2.5 md:text-[14px]">
                  6 CITIES · 13 MCP
                </span>
              </div>
            </div>

            <Sparkle
              className="hero-sparkle absolute left-[6%] bottom-[16%] z-[6]"
              size={30}
              color="var(--red)"
            />
            <Sparkle
              className="hero-sparkle absolute right-[8%] bottom-[20%] z-[6]"
              size={20}
              color="var(--yellow)"
              delay={0.8}
            />
            <Sparkle
              className="hero-sparkle absolute right-[20%] top-[8%] z-[6]"
              size={14}
              color="var(--brown)"
              delay={1.4}
            />
          </div>
        </div>

        {/* transparent R3F procedural Indian snacks floating at the edges */}
        <Hero3D />
      </div>

      {/* scrolling menu ticker riding inside the red sauce band */}
      <div className="hero-ticker relative">
        <Ticker />
      </div>
    </section>
  );
}
