"use client";

import { useEffect, useRef } from "react";
import { gsap } from "@/src/lib/gsap";
import { TWIGGY_BENTO_MEDIA, TWIGGY_STATS } from "@/src/data/twiggy-landing-data";
import TiltCard from "./TiltCard";
import { Sparkle } from "./Sparkle";

export default function Community({
  onLaunchPrompt,
}: {
  onLaunchPrompt: (prompt?: string) => void;
}) {
  const ref = useRef<HTMLElement>(null);

  useEffect(() => {
    const ctx = gsap.context(() => {
      gsap.from(".community-title", {
        scale: 0.72,
        opacity: 0,
        y: 40,
        duration: 0.85,
        ease: "back.out(1.8)",
        scrollTrigger: { trigger: ".community-title-wrap", start: "top 80%" },
      });
      gsap.from(".community-aside", {
        y: 30,
        opacity: 0,
        duration: 0.7,
        scrollTrigger: { trigger: ".community-title-wrap", start: "top 78%" },
      });

      gsap.from(".bento-card", {
        y: 120,
        opacity: 0,
        duration: 0.9,
        stagger: 0.14,
        ease: "power3.out",
        scrollTrigger: { trigger: ".community-grid", start: "top 82%" },
      });

      gsap.utils.toArray<HTMLElement>(".stat-num").forEach((el) => {
        const target = Number(el.dataset.count ?? "0");
        const obj = { v: 0 };
        gsap.to(obj, {
          v: target,
          duration: 1.7,
          ease: "power2.out",
          scrollTrigger: { trigger: el, start: "top 88%" },
          onUpdate: () => {
            el.textContent = Math.round(obj.v).toLocaleString("en-IN");
          },
        });
      });

      gsap.from(".stat-pop", {
        scale: 0.5,
        opacity: 0,
        duration: 0.7,
        ease: "back.out(2)",
        scrollTrigger: { trigger: ".stat-num", start: "top 88%" },
      });
    }, ref);

    return () => ctx.revert();
  }, []);

  return (
    <section
      id="guardrails"
      ref={ref}
      className="relative bg-[color:var(--cream)] px-5 pb-28 pt-8 md:px-10"
    >
      <div className="community-title-wrap mx-auto flex max-w-[1240px] flex-col gap-6 md:flex-row md:items-end md:justify-between">
        <h2 className="font-display text-[clamp(30px,3.8vw,46px)] leading-[1.15]">
          <span className="community-title hl-pill">Built For Safe</span>
          <span className="mt-1 flex items-center gap-3 text-[color:var(--brown)]">
            AI Ordering
            <Sparkle size={22} color="var(--red)" />
          </span>
        </h2>
        <p className="community-aside body-bold max-w-[350px] text-[13px] leading-[1.65] text-[color:var(--brown)]">
          Every promise is enforced in TypeScript and PostgreSQL inside the MCP server — never left
          to prompt hope alone.
        </p>
      </div>

      <div className="community-grid mx-auto mt-12 grid max-w-[1240px] gap-7 md:grid-cols-12">
        {/* stats card with count-up verified dataset numbers */}
        <TiltCard className="md:col-span-4">
          <article className="bento-card flex h-full flex-col justify-center rounded-[24px] bg-[color:var(--cream-soft)] px-7 py-8 ring-1 ring-[rgba(61,36,21,0.14)] shadow-[0_18px_38px_rgba(80,40,10,0.12)]">
            <p className="body-bold text-[11.5px] tracking-[0.2em] text-[color:var(--orange)]">
              TWIGGY GENIE IN NUMBERS
            </p>
            <div className="mt-5 space-y-5">
              {TWIGGY_STATS.map((stat) => (
                <div key={stat.key} className="flex items-baseline gap-2.5">
                  <span
                    className="stat-num font-display text-[38px] leading-none text-[color:var(--red)]"
                    data-count={stat.value}
                  >
                    0
                  </span>
                  {stat.suffix && (
                    <span className="font-display -ml-1.5 text-[24px] leading-none text-[color:var(--red)]">
                      {stat.suffix}
                    </span>
                  )}
                  <span className="body-bold text-[11.5px] tracking-[0.08em] text-[color:var(--brown)]">
                    {stat.label}
                  </span>
                </div>
              ))}
              <div className="flex items-baseline gap-2.5 border-t border-[rgba(61,36,21,0.12)] pt-4">
                <span className="stat-pop font-display text-[38px] leading-none text-[color:var(--teal)]">
                  0
                </span>
                <span className="body-bold text-[11.5px] tracking-[0.08em] text-[color:var(--brown)]">
                  ALLERGEN &amp; DIET LEAKS
                </span>
              </div>
            </div>
          </article>
        </TiltCard>

        {/* wide guardrails card */}
        <TiltCard className="md:col-span-8">
          <article className="bento-card flex h-full flex-col justify-between gap-6 rounded-[24px] bg-gradient-to-br from-[#e2d3bf] to-[#cdbba6] px-8 py-8 shadow-[0_18px_38px_rgba(80,50,10,0.18)] md:flex-row md:items-center">
            <div className="max-w-[390px]">
              <p className="body-bold text-[10.5px] tracking-[0.2em] text-[color:var(--rust)]">
                OWASP MCP TOP 10 DEFENSE
              </p>
              <h3 className="font-display mt-1 text-[24px] text-white drop-shadow-[0_2px_0_rgba(120,80,40,0.25)]">
                CODE-LEVEL GUARDRAILS
              </h3>
              <p className="body-bold mt-3 text-[13px] leading-[1.6] text-[#5a3116]">
                Synonym allergen firewalls (moongfali → peanuts, malai/paneer → dairy), strict
                Jain/Veg gates, closed-kitchen blockers, and a sanitizer neutralizing 8 hidden
                prompt-injection traps with a live Security Shield badge.
              </p>
              <button
                type="button"
                className="btn-pill mt-5"
                onClick={() =>
                  onLaunchPrompt(
                    "Show me peanut-free and Jain-safe paneer dishes under ₹400",
                  )
                }
              >
                TEST FIREWALLS
              </button>
            </div>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={TWIGGY_BENTO_MEDIA.guardrailsImage}
              alt={TWIGGY_BENTO_MEDIA.guardrailsAlt}
              className="h-[168px] w-full rounded-[18px] object-cover md:h-[180px] md:w-[210px]"
            />
          </article>
        </TiltCard>

        {/* wine card: Hinglish, voice & smart combos */}
        <TiltCard className="md:col-span-7">
          <article className="bento-card flex h-full flex-col rounded-[24px] bg-[color:var(--wine)] px-8 pb-9 pt-8 shadow-[0_18px_38px_rgba(80,10,20,0.22)]">
            <p className="body-bold text-[10.5px] tracking-[0.2em] text-[color:var(--yellow)]">
              SMART COMBOS · GROUP CARTS · OPEN-METEO
            </p>
            <h3 className="font-display mt-1 text-[24px] tracking-[0.02em] text-white">
              HINGLISH, VOICE &amp; SMART COMBOS
            </h3>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={TWIGGY_BENTO_MEDIA.feastImage}
              alt={TWIGGY_BENTO_MEDIA.feastAlt}
              className="mt-5 h-[220px] w-full rounded-[18px] object-cover md:h-[240px]"
            />
            <p className="body-bold mt-5 max-w-[460px] text-[13px] leading-[1.6] text-white/95">
              Speak &ldquo;bina pyaaz lehsun kuch spicy combo bana do&rdquo; with push-to-talk
              voice, swap dishes atomically in one turn, check live monsoon weather chips, or share
              a group-order link with friends.
            </p>
            <div className="mt-6">
              <button
                type="button"
                className="btn-pill"
                onClick={() =>
                  onLaunchPrompt(
                    "Build a vegetarian dinner combo with main, side, and drink under ₹550",
                  )
                }
              >
                TRY VOICE &amp; HINGLISH
              </button>
            </div>
          </article>
        </TiltCard>

        {/* magenta card: two-step lock & live SSE tracking */}
        <TiltCard className="md:col-span-5">
          <article className="bento-card flex h-full flex-col justify-between rounded-[24px] bg-[color:var(--magenta)] px-8 pb-8 pt-8 shadow-[0_18px_38px_rgba(120,10,50,0.22)]">
            <div>
              <p className="body-bold text-[10.5px] tracking-[0.2em] text-white/80">
                SINGLE-USE CONFIRMATION_ID
              </p>
              <h3 className="font-display mt-1 text-[24px] text-white">
                LIVE SSE &amp; TWO-STEP LOCK
              </h3>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={TWIGGY_BENTO_MEDIA.chaatImage}
                alt={TWIGGY_BENTO_MEDIA.chaatAlt}
                className="mt-4 h-[160px] w-full rounded-[14px] object-cover"
              />
              <p className="body-bold mt-4 text-[13px] leading-[1.6] text-white/95">
                Every order mints a 5-minute SHA-256 cart hash via preview_order, gates totals over
                ₹2,000, and streams PLACED → DELIVERED live into chat via Server-Sent Events.
              </p>
            </div>
            <button
              type="button"
              className="btn-pill mt-5 self-start"
              onClick={() => onLaunchPrompt()}
            >
              OPEN /APP
            </button>
          </article>
        </TiltCard>
      </div>
    </section>
  );
}
