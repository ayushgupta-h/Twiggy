"use client";

import { useEffect, useRef } from "react";
import { gsap } from "@/src/lib/gsap";
import { TWIGGY_CITIES } from "@/src/data/twiggy-landing-data";
import TiltCard from "./TiltCard";

export default function Cities({
  onSelectCity,
}: {
  onSelectCity: (prompt: string) => void;
}) {
  const ref = useRef<HTMLElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const mm = gsap.matchMedia();

    /* ---------- desktop: pinned horizontal scroll ---------- */
    mm.add("(min-width: 768px)", () => {
      const track = trackRef.current;
      if (!track) return;
      const distance = () => Math.max(0, track.scrollWidth - window.innerWidth);

      const travel = gsap.to(track, {
        x: () => -distance(),
        ease: "none",
        scrollTrigger: {
          trigger: ref.current,
          start: "top top",
          end: () => `+=${distance() + window.innerHeight * 0.4}`,
          pin: true,
          scrub: 1,
          anticipatePin: 1,
          invalidateOnRefresh: true,
        },
      });

      gsap.from(".cities-line", {
        yPercent: 120,
        opacity: 0,
        duration: 0.9,
        stagger: 0.14,
        ease: "power4.out",
        scrollTrigger: { trigger: ".cities-intro", start: "top 80%" },
      });

      gsap.utils.toArray<HTMLElement>(".city-img").forEach((img) => {
        const card = img.closest(".city-card") as HTMLElement | null;
        if (!card) return;
        gsap.fromTo(
          img,
          { xPercent: -9 },
          {
            xPercent: 9,
            ease: "none",
            scrollTrigger: {
              trigger: card,
              containerAnimation: travel,
              start: "left right",
              end: "right left",
              scrub: true,
            },
          },
        );
      });
    });

    /* ---------- mobile: vertical stack with classic reveals ---------- */
    mm.add("(max-width: 767px)", () => {
      gsap.from(".cities-line", {
        yPercent: 120,
        opacity: 0,
        duration: 0.85,
        stagger: 0.14,
        ease: "power4.out",
        scrollTrigger: { trigger: ".cities-intro", start: "top 78%" },
      });
      gsap.from(".city-card", {
        y: 100,
        opacity: 0,
        rotation: 1.5,
        duration: 0.85,
        stagger: 0.12,
        ease: "power3.out",
        scrollTrigger: { trigger: ".cities-track", start: "top 85%" },
      });
    });

    return () => mm.revert();
  }, []);

  return (
    <section id="cities" ref={ref} className="relative overflow-hidden bg-[color:var(--cream)]">
      <div
        ref={trackRef}
        className="cities-track flex flex-col gap-8 px-5 pb-16 pt-20 md:h-[100svh] md:flex-row md:items-center md:gap-9 md:px-10 md:pb-24 md:pt-10"
      >
        {/* intro panel */}
        <div className="cities-intro w-full shrink-0 md:w-[42vw] md:min-w-[42vw]">
          <p className="body-bold text-[11.5px] tracking-[0.2em] text-[color:var(--orange)]">
            01 — 6 INDIAN CITIES
          </p>
          <h2 className="font-display mt-4 text-[clamp(34px,4.4vw,56px)] leading-[1.04] text-[color:var(--brown)]">
            <span className="block overflow-hidden">
              <span className="cities-line block">WE BELIEVE THAT</span>
            </span>
            <span className="block overflow-hidden pb-1">
              <span className="sticker cities-line block">SAFE CRAVINGS</span>
            </span>
            <span className="block overflow-hidden">
              <span className="cities-line block">CAN BE DELIVERED</span>
            </span>
          </h2>
          <p className="body-bold mt-6 max-w-[420px] text-[13.5px] leading-[1.65] text-[color:var(--brown)]">
            120 seeded kitchens and 3,000 real dishes across Bengaluru, Hyderabad, Mumbai, Delhi,
            Chennai, and Pune — every order checked against your diet, allergens, and open status.
          </p>
          <button
            type="button"
            className="btn-pill mt-6"
            onClick={() => onSelectCity(TWIGGY_CITIES[0]!.prompt)}
          >
            EXPLORE IN GENIE
          </button>
        </div>

        {/* 6 Indian city posters riding the horizontal track */}
        {TWIGGY_CITIES.map((c, i) => (
          <TiltCard key={c.city} className="w-full shrink-0 md:w-[32vw] md:min-w-[32vw]">
            <article className="city-card flex h-full flex-col overflow-hidden rounded-[24px] shadow-[0_18px_38px_rgba(80,40,10,0.16)]">
              <div className="relative h-[230px] overflow-hidden md:h-[290px]">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={c.image}
                  alt={c.alt}
                  className="city-img h-[112%] w-[124%] max-w-none object-cover"
                />
                <span className="font-display absolute right-5 top-3 z-[2] text-[48px] leading-none text-white/90 drop-shadow-[0_2px_8px_rgba(60,20,0,0.45)]">
                  0{i + 1}
                </span>
                <span className="body-bold absolute bottom-3 left-4 z-[2] rounded-full bg-[color:var(--brown)]/80 px-3 py-1 text-[10px] tracking-[0.14em] text-[color:var(--cream)] backdrop-blur-sm">
                  {c.kitchens} KITCHENS · {c.dishes} DISHES
                </span>
              </div>
              <div className="flex flex-1 flex-col justify-between px-7 pb-8 pt-6" style={{ background: c.bg }}>
                <div>
                  <h3 className="font-display text-[26px] leading-tight text-white lg:text-[29px]">
                    <span className="mr-2 block text-[15px] tracking-[0.04em] text-white/80">
                      {c.greeting}
                    </span>
                    {c.city.toUpperCase()}
                  </h3>
                  <p className="body-bold mt-2.5 text-[13px] leading-[1.55] text-white/95">
                    {c.tagline}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onSelectCity(c.prompt)}
                  className="btn-pill btn-pill--cream mt-5 self-start text-[11px]"
                >
                  ASK GENIE IN {c.city.toUpperCase()}
                </button>
              </div>
            </article>
          </TiltCard>
        ))}
      </div>
    </section>
  );
}
