"use client";

import { useEffect, useRef } from "react";
import { gsap } from "@/src/lib/gsap";
import { TWIGGY_CITIES } from "@/src/data/twiggy-landing-data";

const PILLARS = [
  { w: "15%", h: "88%", bg: "#d8791f", left: "1%", fork: false },
  { w: "9%", h: "64%", bg: "#8c1010", left: "17%", fork: false },
  { w: "12%", h: "82%", bg: "#d0200f", left: "27%", fork: true },
  { w: "13%", h: "95%", bg: "#2ea89a", left: "40%", fork: true },
  { w: "8%", h: "58%", bg: "#e9ba3f", left: "54%", fork: false },
  { w: "12%", h: "76%", bg: "#c41309", left: "62%", fork: true },
  { w: "10%", h: "68%", bg: "#6e1b28", left: "75%", fork: false },
  { w: "14%", h: "84%", bg: "#e31c1c", left: "85%", fork: true },
];

function Fork({ color }: { color: string }) {
  return (
    <svg viewBox="0 0 40 120" className="h-[46%] w-auto opacity-90" fill={color} aria-hidden="true">
      <path d="M8 0 L12 34 L12 0 L16 0 L16 34 L20 34 L20 0 L24 0 L24 34 L28 0 L32 0 L32 36 C32 44 27 48 24 50 L24 120 L16 120 L16 50 C13 48 8 44 8 36 Z" />
    </svg>
  );
}

export default function Footer({
  onLaunchPrompt,
}: {
  onLaunchPrompt: (prompt?: string) => void;
}) {
  const ref = useRef<HTMLElement>(null);

  useEffect(() => {
    const ctx = gsap.context(() => {
      gsap.from(".footer-cta", {
        y: 54,
        opacity: 0,
        duration: 0.85,
        ease: "power3.out",
        scrollTrigger: { trigger: ".footer-cta", start: "top 88%" },
      });

      gsap.from(".pillar", {
        yPercent: 105,
        duration: 1,
        stagger: 0.07,
        ease: "power2.out",
        scrollTrigger: {
          trigger: ref.current,
          start: "top 70%",
          end: "top 8%",
          scrub: 1,
        },
      });

      gsap.fromTo(
        ".wordmark-fill",
        { clipPath: "inset(100% 0% 0% 0%)" },
        {
          clipPath: "inset(0% 0% 0% 0%)",
          ease: "none",
          scrollTrigger: {
            trigger: ".wordmark-zone",
            start: "top 78%",
            end: "bottom 55%",
            scrub: 1,
          },
        },
      );

      gsap.from(".footer-cols", {
        y: 46,
        opacity: 0,
        duration: 0.8,
        scrollTrigger: { trigger: ".footer-cols", start: "top 92%" },
      });
    }, ref);

    return () => ctx.revert();
  }, []);

  return (
    <footer ref={ref} className="relative">
      {/* CTA row */}
      <div className="footer-cta relative bg-[color:var(--red)] px-6 pb-6 pt-14 text-center md:pt-20">
        <p className="body-bold text-[11.5px] tracking-[0.2em] text-white/85">
          6 INDIAN CITIES · 120 KITCHENS · 3,000 DISHES
        </p>
        <div className="mx-auto mt-4 flex max-w-[960px] flex-col items-center justify-center gap-5 md:flex-row">
          <h2 className="font-display text-[clamp(32px,4.8vw,58px)] leading-none text-white">
            HUNGRY? ASK GENIE NOW
          </h2>
          <button
            type="button"
            className="btn-pill btn-pill--cream"
            onClick={() => onLaunchPrompt()}
          >
            ORDER WITH GENIE
          </button>
        </div>
      </div>

      {/* scrubbed rising pillars + giant cream-filling TWIGGY wordmark */}
      <div className="wordmark-zone relative h-[280px] overflow-hidden bg-[color:var(--red)] md:h-[380px]">
        {PILLARS.map((p, i) => (
          <div
            key={i}
            className="pillar absolute bottom-[-6px] flex justify-center rounded-t-[999px] pt-5"
            style={{
              width: p.w,
              height: p.h,
              left: p.left,
              background: `linear-gradient(180deg, ${p.bg} 0%, rgba(0,0,0,0.22) 130%), ${p.bg}`,
            }}
          >
            {p.fork && <Fork color="rgba(0,0,0,0.28)" />}
          </div>
        ))}
        <div className="pointer-events-none absolute inset-x-0 bottom-[10%] z-[6] select-none">
          <div className="relative mx-auto w-fit">
            <h2 className="wordmark font-display outline-text text-center text-[clamp(70px,16.5vw,236px)] leading-[0.85]">
              TWIGGY
            </h2>
            <h2
              aria-hidden="true"
              className="wordmark-fill font-display absolute inset-0 text-center text-[clamp(70px,16.5vw,236px)] leading-[0.85] text-[color:var(--cream)] [clip-path:inset(100%_0%_0%_0%)]"
            >
              TWIGGY
            </h2>
          </div>
        </div>
      </div>

      {/* dark footer columns */}
      <div className="relative bg-gradient-to-b from-[#8c0f0f] to-[#520606] px-6 pb-5 pt-14 md:px-12">
        <div className="footer-cols mx-auto flex max-w-[1240px] flex-col gap-10 md:flex-row md:justify-between">
          <div className="max-w-[260px]">
            <p className="font-display text-[20px] text-[color:var(--cream)]">TWIGGY GENIE</p>
            <p className="body-bold mt-2 text-[12px] leading-[1.6] text-white/80">
              Guardrailed AI food commerce backed by a stateless Streamable HTTP MCP server at{" "}
              <code className="text-[color:var(--yellow)]">/mcp</code>.
            </p>
            <p className="body-bold mt-3 text-[11px] text-white/75">
              Demo login: <span className="text-white">demo@twiggy.app</span> /{" "}
              <span className="text-white">demo1234</span>
            </p>
          </div>

          <div>
            <p className="font-display text-[15px] text-white">Order by city</p>
            <ul className="mt-3 space-y-1.5">
              {TWIGGY_CITIES.map((c) => (
                <li key={c.city}>
                  <button
                    type="button"
                    onClick={() => onLaunchPrompt(c.prompt)}
                    className="body-bold cursor-pointer text-[12px] text-white/85 transition hover:text-white"
                  >
                    {c.city}
                  </button>
                </li>
              ))}
            </ul>
          </div>

          <div>
            <p className="font-display text-[15px] text-white">Safety Guardrails</p>
            <ul className="mt-3 space-y-1.5 text-[12px] text-white/85">
              <li>
                <a href="#guardrails" className="body-bold hover:text-white">
                  Diet &amp; Allergen Firewalls
                </a>
              </li>
              <li>
                <a href="#guardrails" className="body-bold hover:text-white">
                  Closed-Kitchen Blocker
                </a>
              </li>
              <li>
                <a href="#guardrails" className="body-bold hover:text-white">
                  OWASP Prompt-Injection Shield
                </a>
              </li>
              <li>
                <a href="#delivering" className="body-bold hover:text-white">
                  Two-Step confirmation_id Lock
                </a>
              </li>
            </ul>
          </div>

          <div>
            <p className="font-display text-[15px] text-white">Genie Superpowers</p>
            <ul className="mt-3 space-y-1.5 text-[12px] text-white/85">
              <li>
                <button
                  type="button"
                  onClick={() =>
                    onLaunchPrompt(
                      "Build a spicy veg combo with main, side, and drink under ₹500",
                    )
                  }
                  className="body-bold cursor-pointer hover:text-white"
                >
                  Smart Combo Builder
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() =>
                    onLaunchPrompt(
                      "Swap my spicy dish for a milder veg alternative under ₹350",
                    )
                  }
                  className="body-bold cursor-pointer hover:text-white"
                >
                  Intelligent Dish Swaps
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onLaunchPrompt()}
                  className="body-bold cursor-pointer hover:text-white"
                >
                  Hinglish &amp; Voice Ordering
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onLaunchPrompt()}
                  className="body-bold cursor-pointer hover:text-white"
                >
                  Live SSE &amp; Group Carts
                </button>
              </li>
            </ul>
          </div>
        </div>

        <div className="footer-legal mx-auto mt-12 flex max-w-[1240px] flex-col items-center gap-3 border-t border-white/10 pt-4 text-[10.5px] text-white/80 md:flex-row md:justify-between">
          <p>© 2026 Twiggy Genie · Stateless MCP v2 Food Commerce</p>
          <p>
            Weather suggestions powered by{" "}
            <a
              href="https://open-meteo.com/"
              target="_blank"
              rel="noreferrer"
              className="underline hover:text-white"
            >
              Open-Meteo (CC BY 4.0)
            </a>
          </p>
        </div>
      </div>
    </footer>
  );
}
