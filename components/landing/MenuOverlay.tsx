"use client";

import { useEffect, useRef, useState } from "react";
import { gsap } from "@/src/lib/gsap";
import { TWIGGY_MENU_LINKS } from "@/src/data/twiggy-landing-data";
import type { ClientUser } from "@/components/auth-profile-modal";
import { lenisRef } from "./SmoothScroll";
import { Sparkle } from "./Sparkle";

export const MENU_TOGGLE_EVENT = "twiggy:menu";

export default function MenuOverlay({
  user,
  onOpenAuth,
}: {
  user: ClientUser | null;
  onOpenAuth: (prompt?: string) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const tlRef = useRef<ReturnType<typeof gsap.timeline> | null>(null);
  const openRef = useRef(false);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const ctx = gsap.context(() => {
      const tl = gsap.timeline({
        paused: true,
        defaults: { ease: "power4.inOut" },
      });
      tl.set(ref.current, { autoAlpha: 1 })
        .fromTo(ref.current, { yPercent: -100 }, { yPercent: 0, duration: 0.55 }, 0)
        .fromTo(
          ".menu-link",
          { y: 90, opacity: 0 },
          {
            y: 0,
            opacity: 1,
            duration: 0.55,
            stagger: 0.07,
            ease: "back.out(1.4)",
          },
          0.25,
        )
        .fromTo(
          ".menu-foot",
          { opacity: 0, y: 20 },
          { opacity: 1, y: 0, duration: 0.4, ease: "power2.out" },
          0.55,
        );
      tlRef.current = tl;
    }, ref);

    return () => {
      lenisRef.current?.start();
      ctx.revert();
    };
  }, []);

  useEffect(() => {
    const setOpenState = (next: boolean) => {
      openRef.current = next;
      setOpen(next);
      const lenis = lenisRef.current;
      if (next) {
        lenis?.stop();
        tlRef.current?.timeScale(1).play();
      } else {
        lenis?.start();
        tlRef.current?.timeScale(1.5).reverse();
      }
    };

    const onToggle = () => setOpenState(!openRef.current);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && openRef.current) setOpenState(false);
    };

    window.addEventListener(MENU_TOGGLE_EVENT, onToggle);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener(MENU_TOGGLE_EVENT, onToggle);
      window.removeEventListener("keydown", onKey);
    };
  }, []);

  function closeAndNavigate(link: (typeof TWIGGY_MENU_LINKS)[number]) {
    if (openRef.current) {
      window.dispatchEvent(new Event(MENU_TOGGLE_EVENT));
    }

    if (link.action === "auth") {
      window.setTimeout(() => onOpenAuth(), 220);
      return;
    }

    const target = document.querySelector<HTMLElement>(link.href);
    if (!target) return;
    window.setTimeout(() => {
      if (lenisRef.current) {
        lenisRef.current.scrollTo(target, { offset: 0, duration: 1.05 });
      } else {
        target.scrollIntoView({ behavior: "smooth" });
      }
    }, 180);
  }

  return (
    <div
      ref={ref}
      role="dialog"
      aria-modal="true"
      aria-label="Twiggy Genie navigation menu"
      aria-hidden={!open}
      className="invisible fixed inset-0 z-[70] flex flex-col bg-[color:var(--cream)]"
      style={{ pointerEvents: open ? "auto" : "none" }}
    >
      <div className="relative z-[2] flex items-center justify-between px-5 pt-6 md:px-10">
        <span className="font-display whitespace-nowrap text-[20px] leading-none text-[color:var(--red)] md:text-[24px]">
          TWIGGY
        </span>
        <button
          type="button"
          className="btn-pill btn-pill--outline"
          onClick={() => window.dispatchEvent(new Event(MENU_TOGGLE_EVENT))}
        >
          CLOSE
          <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true">
            <path
              d="M1 1l10 10M11 1L1 11"
              stroke="var(--brown)"
              strokeWidth="1.8"
              strokeLinecap="round"
            />
          </svg>
        </button>
      </div>

      <nav className="relative z-[2] flex flex-1 flex-col justify-center px-5 md:px-16">
        {TWIGGY_MENU_LINKS.map((l, i) => {
          const displayLabel =
            l.label === "SIGN IN / DEMO" && user ? `OPEN GENIE (${user.city.toUpperCase()})` : l.label;
          return (
            <button
              key={l.label}
              type="button"
              className="menu-link group relative block overflow-hidden py-1.5 text-left md:py-2 cursor-pointer"
              onClick={() => closeAndNavigate(l)}
            >
              <span className="body-bold mr-4 align-top text-[11px] tracking-[0.2em] text-[color:var(--orange)] md:text-[13px]">
                0{i + 1}
              </span>
              <span className="relative inline-block">
                <span
                  className="menu-fill absolute -inset-x-[0.18em] -inset-y-[0.06em] rounded-[0.28em] bg-[color:var(--red)]"
                  aria-hidden="true"
                />
                <span className="menu-label font-display relative block text-[clamp(28px,5.2vw,68px)] leading-[1.04] text-[color:var(--brown)] transition-colors duration-300 group-hover:text-[color:var(--cream)]">
                  {displayLabel}
                </span>
              </span>
              <span className="body-bold ml-4 hidden text-[11px] tracking-[0.12em] text-[color:var(--rust)] opacity-75 lg:inline">
                {l.note}
              </span>
            </button>
          );
        })}
      </nav>

      <div className="menu-foot relative z-[2] pb-6 pt-2 text-center">
        <Sparkle className="mr-2 inline-block" size={14} color="var(--red)" />
        <span className="body-bold text-[11px] tracking-[0.22em] text-[color:var(--brown)]">
          6 CITIES · 120 KITCHENS · 3,000 DISHES · 13 MCP TOOLS
        </span>
        <Sparkle className="ml-2 inline-block" size={14} color="var(--red)" />
      </div>

      <div className="relative z-[1]" aria-hidden="true">
        <SauceStrip />
      </div>
    </div>
  );
}

function SauceStrip() {
  return (
    <div className="w-full leading-[0]">
      <svg viewBox="0 0 1440 60" preserveAspectRatio="none" className="block h-[38px] w-full">
        <rect x="0" y="30" width="1440" height="30" fill="var(--red)" />
        {Array.from({ length: 15 }, (_, i) => (
          <circle
            key={i}
            cx={48 + i * 96}
            cy={30 - ((i * 31) % 3) * 4}
            r={26 + ((i * 19) % 3) * 3}
            fill="var(--red)"
          />
        ))}
      </svg>
    </div>
  );
}
