"use client";

import dynamic from "next/dynamic";
import { useEffect, useRef } from "react";
import { gsap } from "@/src/lib/gsap";
import { TWIGGY_DELIVERING_MEDIA } from "@/src/data/twiggy-landing-data";
import { DripTop } from "./WaveEdge";

const Delivering3D = dynamic(() => import("./Delivering3D"), { ssr: false });

export default function Delivering({ onLaunchApp }: { onLaunchApp: () => void }) {
  const ref = useRef<HTMLElement>(null);

  useEffect(() => {
    const ctx = gsap.context(() => {
      gsap.from(".deliver-badge", {
        scale: 0.6,
        opacity: 0,
        rotation: -18,
        duration: 1,
        ease: "back.out(1.6)",
        scrollTrigger: { trigger: ref.current, start: "top 66%" },
      });
      gsap.from(".deliver-head", {
        y: 60,
        opacity: 0,
        duration: 0.9,
        ease: "power3.out",
        scrollTrigger: { trigger: ref.current, start: "top 64%" },
      });
      gsap.from(".deliver-btn", {
        y: 30,
        opacity: 0,
        duration: 0.7,
        delay: 0.15,
        scrollTrigger: { trigger: ref.current, start: "top 58%" },
      });

      /* scrub parallax on outer wrappers (yPercent) — separate from inner idle bob (y px) */
      gsap.to(".pill-top-scrub", {
        yPercent: -45,
        ease: "none",
        scrollTrigger: {
          trigger: ref.current,
          start: "top bottom",
          end: "bottom top",
          scrub: 1.2,
        },
      });
      gsap.to(".pill-bot-scrub", {
        yPercent: -65,
        rotation: -6,
        ease: "none",
        scrollTrigger: {
          trigger: ref.current,
          start: "top bottom",
          end: "bottom top",
          scrub: 1.5,
        },
      });

      const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      if (!reduced) {
        gsap.to(".pill-top-bob", {
          y: "+=14",
          duration: 2.4,
          yoyo: true,
          repeat: -1,
          ease: "sine.inOut",
        });
        gsap.to(".pill-bot-bob", {
          y: "+=18",
          duration: 2.9,
          yoyo: true,
          repeat: -1,
          ease: "sine.inOut",
          delay: 0.4,
        });
      }
    }, ref);

    return () => ctx.revert();
  }, []);

  return (
    <section id="delivering" ref={ref} className="relative">
      <DripTop />

      <div className="relative overflow-hidden bg-[color:var(--red)] pb-24 pt-16 md:pb-32">
        <Delivering3D />

        {/* floating dish capsules */}
        <div className="pill-top-scrub pointer-events-none absolute right-[5%] top-[8%] z-[4] hidden md:block">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={TWIGGY_DELIVERING_MEDIA.topCapsuleImage}
            alt={TWIGGY_DELIVERING_MEDIA.topCapsuleAlt}
            className="pill-top-bob h-[108px] w-[108px] rounded-[44%] border-2 border-[color:var(--cream)] object-cover shadow-[0_16px_30px_rgba(60,0,0,0.35)]"
          />
        </div>
        <div className="pill-bot-scrub pointer-events-none absolute bottom-[8%] left-[4%] z-[4] hidden md:block">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={TWIGGY_DELIVERING_MEDIA.bottomCapsuleImage}
            alt={TWIGGY_DELIVERING_MEDIA.bottomCapsuleAlt}
            className="pill-bot-bob h-[112px] w-[112px] rounded-[50%] border-2 border-[color:var(--cream)] object-cover shadow-[0_16px_30px_rgba(60,0,0,0.35)]"
          />
        </div>

        <div className="relative z-[5] mx-auto grid max-w-[1100px] items-center gap-12 px-6 md:grid-cols-[0.9fr_1.1fr]">
          {/* rotating circular badge around Chettinad thali */}
          <div className="deliver-badge relative mx-auto grid h-[290px] w-[290px] place-items-center md:h-[360px] md:w-[360px]">
            <svg
              viewBox="0 0 200 200"
              className="rotator absolute inset-0 h-full w-full"
              aria-hidden="true"
            >
              <defs>
                <path
                  id="twiggy-deliver-circle"
                  d="M100,100 m-80,0 a80,80 0 1,1 160,0 a80,80 0 1,1 -160,0"
                  fill="none"
                />
              </defs>
              <text
                fill="var(--cream)"
                fontSize="13.5"
                fontWeight="800"
                letterSpacing="2.4"
              >
                <textPath href="#twiggy-deliver-circle">
                  GUARDRAILED BY MCP • TWIGGY GENIE •
                </textPath>
              </text>
            </svg>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={TWIGGY_DELIVERING_MEDIA.badgeImage}
              alt={TWIGGY_DELIVERING_MEDIA.badgeAlt}
              className="h-[186px] w-[186px] rounded-full border-4 border-[color:var(--cream)] object-cover shadow-[0_18px_36px_rgba(70,0,0,0.4)] md:h-[224px] md:w-[224px]"
            />
          </div>

          {/* workflow copy */}
          <div className="deliver-head text-center md:text-left">
            <p className="body-bold text-[11.5px] tracking-[0.2em] text-[color:var(--yellow)]">
              02 — HOW TWIGGY GENIE WORKS
            </p>
            <h2 className="font-display mt-3 text-[clamp(30px,3.8vw,46px)] leading-[1.06] text-white">
              DELIVERING WITH GENIE
            </h2>
            <p className="body-bold mx-auto mt-4 max-w-[560px] text-[13.5px] leading-[1.68] text-white/95 md:mx-0">
              Your chat connects directly to our stateless Streamable HTTP MCP server at{" "}
              <code className="rounded bg-black/20 px-1.5 py-0.5 text-[12px] text-[color:var(--cream)]">
                /mcp
              </code>
              . Every search calculates deterministic Haversine ETAs, reconciles packaging,
              delivery, and 5% GST from one pricing engine, and locks checkout behind a single-use{" "}
              <code className="rounded bg-black/20 px-1.5 py-0.5 text-[12px] text-[color:var(--cream)]">
                confirmation_id
              </code>{" "}
              before dispatching your order.
            </p>
            <div className="deliver-btn mt-7 flex flex-wrap justify-center gap-3 md:justify-start">
              <button
                type="button"
                className="btn-pill btn-pill--cream"
                onClick={onLaunchApp}
              >
                LAUNCH TWIGGY GENIE
              </button>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
