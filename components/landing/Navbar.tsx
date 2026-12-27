"use client";

import { useEffect, useRef } from "react";
import Link from "next/link";
import { ArrowRight, LogOut } from "lucide-react";
import { gsap } from "@/src/lib/gsap";
import { onAppReady } from "@/src/lib/appReady";
import type { ClientUser } from "@/components/auth-profile-modal";
import { MENU_TOGGLE_EVENT } from "./MenuOverlay";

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
