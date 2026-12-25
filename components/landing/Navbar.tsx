"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowRight, LogOut } from "lucide-react";
import { gsap } from "@/src/lib/gsap";
import { onAppReady } from "@/src/lib/appReady";
import type { ClientUser } from "@/components/auth-profile-modal";
import { MENU_TOGGLE_EVENT } from "./MenuOverlay";

/** Tiny procedural saffron-laddoo sprite markup for the fly-to-craving micro-interaction. */
const LADDOO_SVG = `<svg width="30" height="30" viewBox="0 0 40 40" aria-hidden="true"><circle cx="20" cy="20" r="17" fill="#e9ba3f" stroke="#7c3d0f" stroke-width="2"/><circle cx="15" cy="14" r="3" fill="#fff2cc"/><circle cx="24" cy="23" r="2.2" fill="#d8791f"/><circle cx="16" cy="25" r="2" fill="#d8791f"/><circle cx="25" cy="15" r="2.2" fill="#2e7d32"/></svg>`;

export default function Navbar({
  user,
  onOpenAuth,
  onLogout,
}: {
  user: ClientUser | null;
  onOpenAuth: (prompt?: string) => void;
  onLogout: () => void;
}) {
  const ref = useRef<HTMLElement>(null);
  const [cravingCount, setCravingCount] = useState(0);
  const cartBtnRef = useRef<HTMLButtonElement>(null);
  const badgeRef = useRef<HTMLSpanElement>(null);
  const menuOpenRef = useRef(false);

  useEffect(() => {
    let intro: ReturnType<typeof gsap.from> | undefined;
    const ctx = gsap.context(() => {
      intro = gsap.from(".nav-anim", {
        y: -26,
        opacity: 0,
        duration: 0.7,
        stagger: 0.08,
        ease: "power3.out",
        delay: 0.12,
        paused: true,
      });
    }, ref);

    const off = onAppReady(() => intro?.play());
    const fallback = window.setTimeout(() => intro?.play(), 2600);
    return () => {
      off();
      window.clearTimeout(fallback);
      ctx.revert();
    };
  }, []);

  useEffect(() => {
    const onToggle = () => {
      menuOpenRef.current = !menuOpenRef.current;
      ref.current
        ?.querySelector<HTMLButtonElement>("[data-menu-btn]")
        ?.setAttribute("aria-expanded", String(menuOpenRef.current));
    };
    window.addEventListener(MENU_TOGGLE_EVENT, onToggle);
    return () => window.removeEventListener(MENU_TOGGLE_EVENT, onToggle);
  }, []);

  function handleAddCraving() {
    const btn = cartBtnRef.current;
    if (!btn) return;

    gsap.fromTo(
      btn,
      { scale: 1 },
      {
        keyframes: [
          { scale: 0.9, duration: 0.09 },
          { scale: 1.08, duration: 0.16 },
          { scale: 1, duration: 0.22 },
        ],
        ease: "power2.out",
      },
    );

    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced) {
      setCravingCount((c) => c + 1);
      return;
    }

    const rect = btn.getBoundingClientRect();
    const sx = Math.min(window.innerWidth - 70, rect.left + rect.width / 2 + 220);
    const sy = window.innerHeight - 50;
    const ex = rect.left + rect.width / 2 - 15;
    const ey = rect.top + rect.height / 2 - 15;

    const sprite = document.createElement("div");
    sprite.style.cssText =
      "position:fixed;left:0;top:0;width:30px;height:30px;z-index:80;pointer-events:none;will-change:transform;";
    sprite.innerHTML = LADDOO_SVG;
    document.body.appendChild(sprite);

    const proxy = { t: 0 };
    const midX = (sx + ex) / 2;
    const midY = Math.min(sy, ey) - 160;

    gsap.to(proxy, {
      t: 1,
      duration: 0.78,
      ease: "power1.inOut",
      onUpdate: () => {
        const t = proxy.t;
        const mt = 1 - t;
        const x = mt * mt * sx + 2 * mt * t * midX + t * t * ex;
        const y = mt * mt * sy + 2 * mt * t * midY + t * t * ey;
        const scale = 0.55 + 0.45 * t;
        sprite.style.transform = `translate(${x}px, ${y}px) scale(${scale}) rotate(${t * 340}deg)`;
      },
      onComplete: () => {
        sprite.remove();
        setCravingCount((c) => c + 1);
        if (badgeRef.current) {
          gsap.fromTo(
            badgeRef.current,
            { scale: 0 },
            { scale: 1, duration: 0.45, ease: "back.out(3)", overwrite: "auto" },
          );
        }
      },
    });
  }

  function handleMenuClick() {
    window.dispatchEvent(new Event(MENU_TOGGLE_EVENT));
  }

  const firstName = user?.name?.trim().split(/\s+/)[0] || "Account";

  return (
    <header
      ref={ref}
      className="relative z-20 flex items-center justify-between gap-3 px-4 pt-5 sm:px-6 md:px-10 md:pt-6"
    >
      <a
        href="#top"
        className="nav-anim font-display whitespace-nowrap text-[20px] leading-none text-[color:var(--red)] md:text-[24px]"
      >
        TWIGGY
      </a>

      <nav className="nav-anim flex items-center gap-2 sm:gap-2.5" aria-label="Primary navigation">
        <button
          ref={cartBtnRef}
          type="button"
          className="btn-pill relative hidden sm:inline-flex"
          onClick={handleAddCraving}
        >
          ADD CRAVING
          {cravingCount > 0 && (
            <span
              ref={badgeRef}
              onClick={(e) => {
                e.stopPropagation();
                onOpenAuth(
                  `I want to order ${cravingCount} craving item${cravingCount === 1 ? "" : "s"} under ₹500`,
                );
              }}
              title="Open cravings in Twiggy Genie"
              className="font-display absolute -right-2 -top-2 grid h-6 min-w-6 cursor-pointer place-items-center rounded-full bg-[color:var(--brown)] px-1 text-[11px] text-[color:var(--cream)]"
            >
              {cravingCount}
            </span>
          )}
        </button>

        {user ? (
          <div className="flex items-center gap-1.5 sm:gap-2">
            <Link
              href="/app"
              className="btn-pill bg-[color:var(--brown)]! text-[color:var(--cream)]!"
            >
              <span className="hidden md:inline">{firstName} · </span>
              OPEN GENIE
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
            <button
              type="button"
              onClick={onLogout}
              aria-label="Sign out"
              title="Sign out"
              className="grid h-9 w-9 place-items-center rounded-full bg-[color:var(--cream-soft)] text-[color:var(--brown)] ring-1 ring-[rgba(61,36,21,0.35)] transition hover:scale-105 cursor-pointer"
            >
              <LogOut className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        ) : (
          <button
            type="button"
            className="btn-pill bg-[color:var(--brown)]! text-[color:var(--cream)]!"
            onClick={() => onOpenAuth()}
          >
            SIGN IN
          </button>
        )}

        <button
          type="button"
          className="btn-pill btn-pill--outline"
          onClick={handleMenuClick}
          data-menu-btn
          aria-expanded="false"
          aria-haspopup="dialog"
        >
          MENU
          <svg width="15" height="11" viewBox="0 0 18 12" fill="none" aria-hidden="true">
            <path
              d="M1 1h16M1 6h16M1 11h16"
              stroke="var(--brown)"
              strokeWidth="1.8"
              strokeLinecap="round"
            />
          </svg>
        </button>
      </nav>
    </header>
  );
}
