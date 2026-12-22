"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import {
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Clock,
  Cpu,
  Flame,
  Lock,
  LogOut,
  MapPin,
  Mic,
  Pause,
  Play,
  Radio,
  ShieldCheck,
  Sparkles,
  User,
  Users,
} from "lucide-react";
import { AuthProfileModal, type ClientUser } from "@/components/auth-profile-modal";
import { FloatingIngredients } from "@/components/landing/floating-ingredients";
import {
  COMBO_OFFERS,
  computeDirection,
  FOOD_WORLDS,
} from "@/src/data/landing-worlds";
import { signOutFirebase } from "@/src/lib/firebase/client";

const AUTOPLAY_MS = 6500;
const DEFAULT_WORLD = FOOD_WORLDS[0]!;

interface SceneState {
  index: number;
  seq: number;
}

export function TwiggyLanding({ initialUser }: { initialUser: ClientUser | null }) {
  const router = useRouter();
  const [user, setUser] = useState<ClientUser | null>(initialUser);
  const [activeIndex, setActiveIndex] = useState(0);
  const [displayedScene, setDisplayedScene] = useState<SceneState>({ index: 0, seq: 0 });
  const [autoplayPaused, setAutoplayPaused] = useState(false);
  const [userInteracted, setUserInteracted] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [pendingPrompt, setPendingPrompt] = useState<string | null>(null);
  const [progressKey, setProgressKey] = useState(0);

  const rootRef = useRef<HTMLDivElement | null>(null);
  const heroSectionRef = useRef<HTMLElement | null>(null);
  const wipeRef = useRef<HTMLDivElement | null>(null);

  // Typography refs (each animated independently)
  const heroBgWordParallaxRef = useRef<HTMLDivElement | null>(null);
  const heroBgWordRef = useRef<HTMLSpanElement | null>(null);
  const heroBadgesRef = useRef<HTMLDivElement | null>(null);
  const heroSubtitleRef = useRef<HTMLParagraphElement | null>(null);
  const heroHeadingRef = useRef<HTMLHeadingElement | null>(null);
  const heroDescRef = useRef<HTMLParagraphElement | null>(null);
  const heroPriceEyebrowRef = useRef<HTMLSpanElement | null>(null);
  const heroPriceRef = useRef<HTMLSpanElement | null>(null);
  const heroCtaRef = useRef<HTMLButtonElement | null>(null);

  // 3D Floating product & shadow refs
  const heroStageTiltRef = useRef<HTMLDivElement | null>(null);
  const heroImageRef = useRef<HTMLDivElement | null>(null);
  const heroFloatRef = useRef<HTMLDivElement | null>(null);
  const heroShadowRef = useRef<HTMLDivElement | null>(null);

  // Dock button refs for spring pulse feedback
  const dockBtnRefs = useRef<Array<HTMLButtonElement | null>>([]);

  // GSAP lifecycle & transition coordination refs
  const exitTlRef = useRef<gsap.core.Timeline | null>(null);
  const enterTlRef = useRef<gsap.core.Timeline | null>(null);
  const bgTweenRef = useRef<gsap.core.Tween | null>(null);
  const pulseTweenRef = useRef<gsap.core.Tween | null>(null);
  const floatTweenRef = useRef<gsap.core.Tween | null>(null);
  const shadowTweenRef = useRef<gsap.core.Tween | null>(null);
  const dockPulseTweenRef = useRef<gsap.core.Tween | null>(null);

  const directionRef = useRef<1 | -1>(1);
  const activeIndexRef = useRef(0);
  const touchStartXRef = useRef<number | null>(null);
  const hasMountedRef = useRef(false);

  const activeWorld = FOOD_WORLDS[activeIndex] ?? DEFAULT_WORLD;
  const displayedWorld = FOOD_WORLDS[displayedScene.index] ?? DEFAULT_WORLD;

  useEffect(() => {
    activeIndexRef.current = activeIndex;
  }, [activeIndex]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    setReducedMotion(mq.matches);
    const handler = (ev: MediaQueryListEvent) => setReducedMotion(ev.matches);
    mq.addEventListener("change", handler);
    return () => mq.removeEventListener("change", handler);
  }, []);

  // Preload all 5 hero food visuals so transitions never flicker
  useEffect(() => {
    for (const w of FOOD_WORLDS) {
      const img = new window.Image();
      img.src = w.image;
    }
  }, []);

  // Seed CSS custom properties for smooth GSAP-only background color tweening
  useLayoutEffect(() => {
    const hero = heroSectionRef.current;
    if (!hero) return;
    hero.style.setProperty("--hero-glow", `${DEFAULT_WORLD.theme.glow}55`);
    hero.style.setProperty("--hero-bg", DEFAULT_WORLD.theme.bg);
    hero.style.setProperty("--hero-deep", DEFAULT_WORLD.theme.bgSecondary);
  }, []);

  // Idle 3D floating levitation & synced breathing floor shadow
  const startIdleFloat = useCallback(() => {
    floatTweenRef.current?.kill();
    shadowTweenRef.current?.kill();
    if (reducedMotion) return;

    if (heroFloatRef.current) {
      floatTweenRef.current = gsap.to(heroFloatRef.current, {
        y: -12,
        rotation: 1.6,
        duration: 2.8,
        repeat: -1,
        yoyo: true,
        ease: "sine.inOut",
      });
    }
    if (heroShadowRef.current) {
      shadowTweenRef.current = gsap.to(heroShadowRef.current, {
        scaleX: 0.84,
        opacity: 0.38,
        duration: 2.8,
        repeat: -1,
        yoyo: true,
        ease: "sine.inOut",
      });
    }
  }, [reducedMotion]);

  useEffect(() => {
    if (reducedMotion) {
      floatTweenRef.current?.kill();
      shadowTweenRef.current?.kill();
      if (heroFloatRef.current) gsap.set(heroFloatRef.current, { y: 0, rotation: 0 });
      if (heroShadowRef.current) gsap.set(heroShadowRef.current, { scaleX: 1, opacity: 0.65 });
      return;
    }
    startIdleFloat();
    return () => {
      floatTweenRef.current?.kill();
      shadowTweenRef.current?.kill();
    };
  }, [reducedMotion, startIdleFloat]);

  // Scroll-triggered reveals for Editorial Menu, Combos, and MCP sections
  useEffect(() => {
    if (reducedMotion || !rootRef.current) return;
    gsap.registerPlugin(ScrollTrigger);

    const ctx = gsap.context(() => {
      gsap.utils.toArray<HTMLElement>("[data-reveal-card]").forEach((el, idx) => {
        gsap.fromTo(
          el,
          { y: 42, opacity: 0 },
          {
            y: 0,
            opacity: 1,
            duration: 0.72,
            ease: "power3.out",
            delay: (idx % 2) * 0.08,
            scrollTrigger: {
              trigger: el,
              start: "top 88%",
              once: true,
            },
          },
        );
      });

      const manifesto = rootRef.current?.querySelector("[data-manifesto]");
      if (manifesto) {
        gsap.fromTo(
          manifesto,
          { y: 50, opacity: 0 },
          {
            y: 0,
            opacity: 1,
            duration: 0.85,
            ease: "power3.out",
            scrollTrigger: {
              trigger: manifesto,
              start: "top 85%",
              once: true,
            },
          },
        );
      }
    }, rootRef);

    return () => ctx.revert();
  }, [reducedMotion]);

  // Clean up all hero timelines and tweens on unmount
  useEffect(() => {
    return () => {
      exitTlRef.current?.kill();
      enterTlRef.current?.kill();
      bgTweenRef.current?.kill();
      pulseTweenRef.current?.kill();
      floatTweenRef.current?.kill();
      shadowTweenRef.current?.kill();
      dockPulseTweenRef.current?.kill();
    };
  }, []);

  // Zero-rerender GSAP pointer parallax & 3D product tilt (desktop only)
  const handleHeroMouseMove = useCallback(
    (e: React.MouseEvent<HTMLElement>) => {
      if (reducedMotion || typeof window === "undefined" || window.innerWidth < 1024) return;
      const rect = e.currentTarget.getBoundingClientRect();
      const nx = (e.clientX - rect.left) / rect.width - 0.5;
      const ny = (e.clientY - rect.top) / rect.height - 0.5;

      if (heroStageTiltRef.current) {
        gsap.to(heroStageTiltRef.current, {
          rotateY: nx * 11,
          rotateX: -ny * 9,
          x: nx * 16,
          y: ny * 12,
          duration: 0.45,
          ease: "power2.out",
          overwrite: "auto",
        });
      }

      if (heroBgWordParallaxRef.current) {
        gsap.to(heroBgWordParallaxRef.current, {
          x: nx * -20,
          y: ny * -12,
          duration: 0.55,
          ease: "power2.out",
          overwrite: "auto",
        });
      }

      const layers = heroSectionRef.current?.querySelectorAll<HTMLElement>(
        "[data-parallax-depth]",
      );
      layers?.forEach((el) => {
        const depth = Number(el.dataset.parallaxDepth ?? 16);
        gsap.to(el, {
          x: nx * depth,
          y: ny * depth,
          duration: 0.5,
          ease: "power2.out",
          overwrite: "auto",
        });
      });
    },
    [reducedMotion],
  );

  const handleHeroMouseLeave = useCallback(() => {
    if (reducedMotion) return;
    if (heroStageTiltRef.current) {
      gsap.to(heroStageTiltRef.current, {
        rotateY: 0,
        rotateX: 0,
        x: 0,
        y: 0,
        duration: 0.65,
        ease: "power3.out",
        overwrite: "auto",
      });
    }
    if (heroBgWordParallaxRef.current) {
      gsap.to(heroBgWordParallaxRef.current, {
        x: 0,
        y: 0,
        duration: 0.65,
        ease: "power3.out",
        overwrite: "auto",
      });
    }
    const layers = heroSectionRef.current?.querySelectorAll<HTMLElement>(
      "[data-parallax-depth]",
    );
    layers?.forEach((el) => {
      gsap.to(el, {
        x: 0,
        y: 0,
        duration: 0.65,
        ease: "power3.out",
        overwrite: "auto",
      });
    });
  }, [reducedMotion]);

  // Phase 1: Immediate dock feedback + CSS-var bg color tween + Exit timeline -> swap scene
  const goToWorld = useCallback(
    (nextIndex: number, fromAuto = false) => {
      const total = FOOD_WORLDS.length;
      const normalized = ((nextIndex % total) + total) % total;
      const current = activeIndexRef.current;
      if (normalized === current) return;

      const targetWorld = FOOD_WORLDS[normalized] ?? DEFAULT_WORLD;
      const dir = computeDirection(current, normalized, total);
      directionRef.current = dir;
      activeIndexRef.current = normalized;

      if (!fromAuto) setUserInteracted(true);
      setActiveIndex(normalized);
      setProgressKey((k) => k + 1);

      // Cancel any in-flight transitions so rapid clicks never overlap or stall
      exitTlRef.current?.kill();
      enterTlRef.current?.kill();
      bgTweenRef.current?.kill();
      pulseTweenRef.current?.kill();
      dockPulseTweenRef.current?.kill();

      const hero = heroSectionRef.current;
      if (reducedMotion) {
        if (hero) {
          hero.style.setProperty("--hero-glow", `${targetWorld.theme.glow}55`);
          hero.style.setProperty("--hero-bg", targetWorld.theme.bg);
          hero.style.setProperty("--hero-deep", targetWorld.theme.bgSecondary);
        }
        setDisplayedScene((prev) => ({ index: normalized, seq: prev.seq + 1 }));
        return;
      }

      // Spring pulse on newly selected dock button
      const activeBtn = dockBtnRefs.current[normalized];
      if (activeBtn) {
        dockPulseTweenRef.current = gsap.fromTo(
          activeBtn,
          { scale: 0.92 },
          { scale: 1.06, duration: 0.42, ease: "back.out(2.2)", overwrite: "auto" },
        );
      }

      // Smooth CSS custom property background color interpolation
      if (hero) {
        bgTweenRef.current = gsap.to(hero, {
          "--hero-glow": `${targetWorld.theme.glow}55`,
          "--hero-bg": targetWorld.theme.bg,
          "--hero-deep": targetWorld.theme.bgSecondary,
          duration: 0.82,
          ease: "power2.inOut",
          overwrite: "auto",
        });
      }

      // Subtle organic radial light-pulse ring behind the product
      if (wipeRef.current) {
        gsap.set(wipeRef.current, { backgroundColor: targetWorld.theme.glow });
        pulseTweenRef.current = gsap.fromTo(
          wipeRef.current,
          { scale: 0.3, opacity: 0.36 },
          { scale: 1.9, opacity: 0, duration: 0.8, ease: "power2.out" },
        );
      }

      // Pause idle float cleanly while dish exits
      floatTweenRef.current?.pause();
      shadowTweenRef.current?.pause();

      const tl = gsap.timeline({
        onComplete: () => {
          setDisplayedScene((prev) => ({ index: normalized, seq: prev.seq + 1 }));
        },
      });
      exitTlRef.current = tl;

      const pieces = hero?.querySelectorAll<HTMLElement>("[data-ingredient-piece]");
      if (pieces && pieces.length > 0) {
        pieces.forEach((el) => {
          const ix = Number(el.dataset.ix ?? 50);
          const iy = Number(el.dataset.iy ?? 50);
          const dx = ix - 50;
          const dy = iy - 50;
          tl.to(
            el,
            {
              x: dx * 2.4,
              y: dy * 2.4,
              scale: 0.25,
              rotate: dir * 48,
              opacity: 0,
              duration: 0.25,
              ease: "power2.in",
            },
            0,
          );
        });
      }

      if (heroImageRef.current) {
        tl.to(
          heroImageRef.current,
          {
            x: -145 * dir,
            y: -24,
            rotateZ: -16 * dir,
            rotateY: -20 * dir,
            scale: 0.7,
            opacity: 0,
            duration: 0.28,
            ease: "power2.in",
          },
          0,
        );
      }

      if (heroShadowRef.current) {
        tl.to(
          heroShadowRef.current,
          {
            scaleX: 0.45,
            opacity: 0,
            duration: 0.24,
            ease: "power2.in",
          },
          0,
        );
      }

      if (heroBgWordRef.current) {
        tl.to(
          heroBgWordRef.current,
          {
            x: -70 * dir,
            scale: 1.1,
            opacity: 0,
            duration: 0.24,
            ease: "power2.in",
          },
          0,
        );
      }

      if (heroBadgesRef.current) {
        tl.to(
          heroBadgesRef.current,
          { y: -12, opacity: 0, duration: 0.18, ease: "power2.in" },
          0,
        );
      }

      if (heroSubtitleRef.current) {
        tl.to(
          heroSubtitleRef.current,
          { y: -12, opacity: 0, duration: 0.18, ease: "power2.in" },
          0.02,
        );
      }

      if (heroHeadingRef.current) {
        tl.to(
          heroHeadingRef.current,
          { yPercent: -105, opacity: 0, duration: 0.24, ease: "power3.in" },
          0,
        );
      }

      if (heroDescRef.current) {
        tl.to(
          heroDescRef.current,
          { y: -10, opacity: 0, duration: 0.18, ease: "power2.in" },
          0.02,
        );
      }

      if (heroPriceEyebrowRef.current) {
        tl.to(
          heroPriceEyebrowRef.current,
          { y: -10, opacity: 0, duration: 0.16, ease: "power2.in" },
          0,
        );
      }

      if (heroPriceRef.current) {
        tl.to(
          heroPriceRef.current,
          { y: -16, scale: 0.85, opacity: 0, duration: 0.2, ease: "power2.in" },
          0.01,
        );
      }

      if (heroCtaRef.current) {
        tl.to(
          heroCtaRef.current,
          { y: -10, scale: 0.92, opacity: 0, duration: 0.18, ease: "power2.in" },
          0.02,
        );
      }
    },
    [reducedMotion],
  );

  // Phase 2: Synchronized spring ENTER before paint whenever displayedScene advances
  useLayoutEffect(() => {
    if (!hasMountedRef.current) {
      hasMountedRef.current = true;
      return;
    }
    if (reducedMotion) return;

    const dir = directionRef.current;
    enterTlRef.current?.kill();

    if (heroFloatRef.current) gsap.set(heroFloatRef.current, { y: 0, rotation: 0 });

    const tl = gsap.timeline({
      onComplete: () => {
        startIdleFloat();
      },
    });
    enterTlRef.current = tl;

    if (heroBgWordRef.current) {
      tl.fromTo(
        heroBgWordRef.current,
        { x: 80 * dir, scale: 1.2, opacity: 0 },
        { x: 0, scale: 1, opacity: 1, duration: 0.66, ease: "power3.out" },
        0,
      );
    }

    if (heroImageRef.current) {
      tl.fromTo(
        heroImageRef.current,
        {
          x: 165 * dir,
          y: -44,
          rotateZ: 18 * dir,
          rotateY: 22 * dir,
          scale: 0.64,
          opacity: 0,
        },
        {
          x: 0,
          y: 0,
          rotateZ: 0,
          rotateY: 0,
          scale: 1,
          opacity: 1,
          duration: 0.78,
          ease: "back.out(1.25)",
        },
        0.02,
      );
    }

    if (heroShadowRef.current) {
      tl.fromTo(
        heroShadowRef.current,
        { scaleX: 0.4, opacity: 0 },
        { scaleX: 1, opacity: 0.65, duration: 0.68, ease: "power3.out" },
        0.08,
      );
    }

    const pieces = heroSectionRef.current?.querySelectorAll<HTMLElement>(
      "[data-ingredient-piece]",
    );
    if (pieces && pieces.length > 0) {
      pieces.forEach((el, idx) => {
        const ix = Number(el.dataset.ix ?? 50);
        const iy = Number(el.dataset.iy ?? 50);
        const dx = ix - 50;
        const dy = iy - 50;
        tl.fromTo(
          el,
          {
            x: dx * 2.9,
            y: dy * 2.9,
            scale: 0.22,
            rotate: -dir * 54,
            opacity: 0,
          },
          {
            x: 0,
            y: 0,
            scale: 1,
            rotate: 0,
            opacity: 1,
            duration: 0.72,
            ease: "back.out(1.38)",
          },
          0.03 + idx * 0.025,
        );
      });
    }

    if (heroBadgesRef.current) {
      tl.fromTo(
        heroBadgesRef.current,
        { y: 16, opacity: 0 },
        { y: 0, opacity: 1, duration: 0.42, ease: "power3.out" },
        0.04,
      );
    }

    if (heroSubtitleRef.current) {
      tl.fromTo(
        heroSubtitleRef.current,
        { y: 16, opacity: 0 },
        { y: 0, opacity: 1, duration: 0.44, ease: "power3.out" },
        0.07,
      );
    }

    if (heroHeadingRef.current) {
      tl.fromTo(
        heroHeadingRef.current,
        { yPercent: 105, opacity: 0 },
        { yPercent: 0, opacity: 1, duration: 0.62, ease: "power4.out" },
        0.08,
      );
    }

    if (heroDescRef.current) {
      tl.fromTo(
        heroDescRef.current,
        { y: 22, opacity: 0 },
        { y: 0, opacity: 1, duration: 0.54, ease: "power3.out" },
        0.16,
      );
    }

    if (heroPriceEyebrowRef.current) {
      tl.fromTo(
        heroPriceEyebrowRef.current,
        { y: 14, opacity: 0 },
        { y: 0, opacity: 1, duration: 0.42, ease: "power3.out" },
        0.12,
      );
    }

    if (heroPriceRef.current) {
      tl.fromTo(
        heroPriceRef.current,
        { y: 28, scale: 0.76, rotateX: -28, opacity: 0 },
        { y: 0, scale: 1, rotateX: 0, opacity: 1, duration: 0.58, ease: "back.out(1.45)" },
        0.14,
      );
    }

    if (heroCtaRef.current) {
      tl.fromTo(
        heroCtaRef.current,
        { y: 16, scale: 0.92, opacity: 0 },
        { y: 0, scale: 1, opacity: 1, duration: 0.46, ease: "power3.out" },
        0.2,
      );
    }
  }, [displayedScene, reducedMotion, startIdleFloat]);

  // Autoplay runs full two-phase Exit -> Enter choreography
  useEffect(() => {
    if (reducedMotion || autoplayPaused || userInteracted || authModalOpen) return;
    const id = window.setInterval(() => {
      if (document.hidden) return;
      goToWorld(activeIndexRef.current + 1, true);
    }, AUTOPLAY_MS);
    return () => window.clearInterval(id);
  }, [reducedMotion, autoplayPaused, userInteracted, authModalOpen, goToWorld]);

  // Keyboard navigation
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (authModalOpen) return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA")) return;
      if (e.key === "ArrowRight") goToWorld(activeIndexRef.current + 1);
      if (e.key === "ArrowLeft") goToWorld(activeIndexRef.current - 1);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [authModalOpen, goToWorld]);

  const handleOpenAuth = (prompt?: string) => {
    setPendingPrompt(prompt ?? null);
    if (user) {
      const dest = prompt ? `/app?prompt=${encodeURIComponent(prompt)}` : "/app";
      router.push(dest);
      return;
    }
    setAuthModalOpen(true);
  };

  const handleAuthSuccess = (nextUser: ClientUser) => {
    setUser(nextUser);
    setAuthModalOpen(false);
    const dest = pendingPrompt
      ? `/app?prompt=${encodeURIComponent(pendingPrompt)}`
      : "/app";
    router.push(dest);
    router.refresh();
  };

  const handleLogout = async () => {
    await signOutFirebase().catch(() => {});
    await fetch("/api/auth/logout", { method: "POST" });
    setUser(null);
    router.refresh();
  };

  return (
    <div ref={rootRef} className="min-h-screen bg-[#0B0908] text-white overflow-x-hidden">
      {/* Floating Theme-Synced Navigation Bar */}
      <header className="fixed inset-x-0 top-3 z-40 px-3 sm:px-6">
        <nav
          aria-label="Primary navigation"
          className="mx-auto flex h-14 max-w-7xl items-center justify-between rounded-full border border-white/15 bg-black/50 px-3.5 sm:px-5 backdrop-blur-xl shadow-2xl"
        >
          <a
            href="#cravings"
            className="flex cursor-pointer items-center gap-2.5 text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-white/70 rounded-full"
          >
            <span
              className="flex h-8 w-8 items-center justify-center rounded-full shadow-md transition-colors duration-500"
              style={{
                backgroundColor: activeWorld.theme.accent,
                color: activeWorld.theme.accentText,
              }}
            >
              <Sparkles className="h-4 w-4" aria-hidden="true" />
            </span>
            <span className="font-display text-lg tracking-wider uppercase leading-none">
              Twiggy Genie
            </span>
          </a>

          <div className="hidden md:flex items-center gap-6 text-xs font-semibold uppercase tracking-[0.14em] text-white/80">
            <a href="#cravings" className="cursor-pointer transition hover:text-white">
              Cravings
            </a>
            <a href="#menu" className="cursor-pointer transition hover:text-white">
              Menu
            </a>
            <a href="#combos" className="cursor-pointer transition hover:text-white">
              Combos
            </a>
            <a href="#mcp" className="cursor-pointer transition hover:text-white">
              AI &amp; MCP
            </a>
          </div>

          <div className="flex items-center gap-2">
            {user ? (
              <>
                <span className="hidden sm:inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/10 px-3 py-1.5 text-xs font-medium text-white">
                  <User className="h-3.5 w-3.5" aria-hidden="true" />
                  {user.name.split(" ")[0]}
                </span>
                <Link
                  href="/app"
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-full px-4 py-2 text-xs font-bold transition-all duration-300 hover:scale-[1.03]"
                  style={{
                    backgroundColor: activeWorld.theme.accent,
                    color: activeWorld.theme.accentText,
                  }}
                >
                  Open Genie
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </Link>
                <button
                  type="button"
                  onClick={handleLogout}
                  aria-label="Log out"
                  title="Log out"
                  className="cursor-pointer rounded-full border border-white/20 bg-white/5 p-2 text-white/80 transition hover:bg-white/15 hover:text-white"
                >
                  <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => handleOpenAuth()}
                  className="cursor-pointer rounded-full border border-white/25 bg-white/10 px-4 py-2 text-xs font-semibold text-white transition hover:bg-white/20 focus:outline-none focus-visible:ring-2 focus-visible:ring-white/80"
                >
                  Sign In
                </button>
                <button
                  type="button"
                  onClick={() => handleOpenAuth(activeWorld.geniePrompt)}
                  className="hidden sm:inline-flex cursor-pointer items-center gap-1.5 rounded-full px-4 py-2 text-xs font-bold transition-all duration-300 hover:brightness-105 focus:outline-none focus-visible:ring-2 focus-visible:ring-white/80"
                  style={{
                    backgroundColor: activeWorld.theme.accent,
                    color: activeWorld.theme.accentText,
                  }}
                >
                  Order Now
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </>
            )}
          </div>
        </nav>
      </header>

      {/* SECTION 1: Full-Viewport Cinematic Food World Hero */}
      <section
        id="cravings"
        ref={heroSectionRef}
        onMouseMove={handleHeroMouseMove}
        onMouseLeave={handleHeroMouseLeave}
        onTouchStart={(e) => {
          touchStartXRef.current = e.touches[0]?.clientX ?? null;
        }}
        onTouchEnd={(e) => {
          const start = touchStartXRef.current;
          const end = e.changedTouches[0]?.clientX ?? null;
          if (start !== null && end !== null) {
            const delta = end - start;
            if (Math.abs(delta) > 48) {
              goToWorld(delta < 0 ? activeIndexRef.current + 1 : activeIndexRef.current - 1);
            }
          }
          touchStartXRef.current = null;
        }}
        className="relative flex min-h-screen flex-col justify-between overflow-hidden pt-24 pb-8"
        style={{
          background:
            "radial-gradient(circle at 50% 42%, var(--hero-glow, #E65B1955) 0%, var(--hero-bg, #8A1F10) 45%, var(--hero-deep, #521008) 100%)",
        }}
      >
        {/* Organic Radial Light-Pulse Bloom behind product */}
        <div
          ref={wipeRef}
          className="pointer-events-none absolute left-1/2 top-[46%] z-0 h-[46rem] w-[46rem] -translate-x-1/2 -translate-y-1/2 rounded-full blur-3xl opacity-0 will-change-transform"
          style={{ backgroundColor: activeWorld.theme.glow }}
          aria-hidden="true"
        />

        {/* Ambient Vignette */}
        <div
          className="pointer-events-none absolute inset-0 z-0 bg-gradient-to-b from-black/25 via-transparent to-black/55"
          aria-hidden="true"
        />

        {/* Background layer floating ingredients (zero-rerender memoized) */}
        <FloatingIngredients
          ingredients={displayedWorld.ingredients}
          layerFilter="bg"
        />

        {/* Massive Oversized Condensed Background Typography */}
        <div
          ref={heroBgWordParallaxRef}
          className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center overflow-hidden select-none will-change-transform"
          aria-hidden="true"
        >
          <span
            ref={heroBgWordRef}
            className="font-display whitespace-nowrap text-[24vw] sm:text-[21vw] lg:text-[19vw] leading-none tracking-tight uppercase text-white/14 will-change-transform"
          >
            {displayedWorld.bgText}
          </span>
        </div>

        {/* Foreground layer floating ingredients (zero-rerender memoized) */}
        <FloatingIngredients
          ingredients={displayedWorld.ingredients}
          layerFilter="fg"
        />

        {/* Hero Main Stage (Preserved 3-Zone Layout: Left Copy · Center Dish · Right Price & CTA) */}
        <div className="relative z-30 mx-auto grid w-full max-w-7xl flex-1 grid-cols-1 items-center gap-8 px-5 sm:px-8 lg:grid-cols-[1fr_1.15fr_0.75fr]">
          {/* Left: Independently Choreographed Editorial Copy */}
          <div className="order-2 lg:order-1 space-y-4 text-center lg:text-left">
            <div
              ref={heroBadgesRef}
              className="inline-flex flex-wrap items-center justify-center lg:justify-start gap-2 will-change-transform"
            >
              <span
                className="inline-flex items-center gap-1.5 rounded-full border border-white/20 px-3 py-1 text-[11px] font-semibold text-white backdrop-blur-md transition-colors duration-500"
                style={{ backgroundColor: displayedWorld.theme.badgeBg }}
              >
                <MapPin className="h-3 w-3" aria-hidden="true" />
                {displayedWorld.city}
              </span>
              <span className="inline-flex items-center gap-1 rounded-full border border-white/20 bg-black/30 px-3 py-1 text-[11px] font-semibold text-white/95">
                <ShieldCheck className="h-3 w-3 text-emerald-300" aria-hidden="true" />
                {displayedWorld.dietBadge}
              </span>
              <span className="inline-flex items-center gap-1 rounded-full border border-white/20 bg-black/30 px-3 py-1 text-[11px] font-semibold text-white/95">
                <Clock className="h-3 w-3" aria-hidden="true" />
                {displayedWorld.etaMins} min ETA
              </span>
            </div>

            <div className="space-y-1.5">
              <p
                ref={heroSubtitleRef}
                className="text-xs font-bold uppercase tracking-[0.22em] text-white/80 will-change-transform"
              >
                {displayedWorld.subtitle}
              </p>
              <div className="overflow-hidden py-0.5">
                <h1
                  ref={heroHeadingRef}
                  className="font-display text-4xl sm:text-5xl xl:text-6xl leading-[0.96] tracking-wide uppercase text-white drop-shadow-md will-change-transform"
                >
                  {displayedWorld.name}
                </h1>
              </div>
            </div>

            <p
              ref={heroDescRef}
              className="mx-auto lg:mx-0 max-w-sm text-sm leading-relaxed text-white/90 will-change-transform"
            >
              {displayedWorld.description}
            </p>
          </div>

          {/* Center: 3D Floating Hero Food Visual + Ground Shadow */}
          <div className="order-1 lg:order-2 flex flex-col items-center justify-center [perspective:1200px]">
            <div
              ref={heroStageTiltRef}
              className="relative flex flex-col items-center justify-center will-change-transform [transform-style:preserve-3d]"
            >
              <div
                ref={heroImageRef}
                className="relative flex items-center justify-center will-change-transform [transform-style:preserve-3d]"
              >
                <div
                  ref={heroFloatRef}
                  className="relative flex items-center justify-center will-change-transform"
                >
                  <div
                    className="pointer-events-none absolute h-[78%] w-[78%] rounded-full blur-3xl opacity-55 transition-colors duration-700"
                    style={{ backgroundColor: displayedWorld.theme.glow }}
                    aria-hidden="true"
                  />
                  <div className="relative h-64 w-64 sm:h-80 sm:w-80 xl:h-[28rem] xl:w-[28rem] rounded-full overflow-hidden shadow-[0_35px_90px_rgba(0,0,0,0.6)] ring-2 ring-white/20">
                    <img
                      src={displayedWorld.image}
                      alt={displayedWorld.alt}
                      className="h-full w-full object-cover scale-[1.03]"
                    />
                  </div>
                </div>
              </div>
              {/* Breathing Ground Shadow synced to 3D float */}
              <div
                ref={heroShadowRef}
                className="mt-4 h-5 w-48 sm:w-64 rounded-full bg-black/60 blur-xl opacity-65 will-change-transform"
                aria-hidden="true"
              />
            </div>
          </div>

          {/* Right: Independently Animated Price & Primary Action Column */}
          <div className="order-3 flex flex-col items-center lg:items-end text-center lg:text-right gap-3 [perspective:800px]">
            <span
              ref={heroPriceEyebrowRef}
              className="text-[11px] font-bold uppercase tracking-[0.24em] text-white/75 will-change-transform"
            >
              Instant Genie Order
            </span>
            <span
              ref={heroPriceRef}
              className="font-display text-5xl xl:text-7xl leading-none tracking-wide text-white drop-shadow-md will-change-transform"
            >
              ₹{displayedWorld.price}
            </span>
            <button
              ref={heroCtaRef}
              type="button"
              onClick={() => handleOpenAuth(displayedWorld.geniePrompt)}
              className="mt-1 inline-flex cursor-pointer items-center gap-2 rounded-full px-7 py-3.5 text-sm font-extrabold shadow-xl transition-transform duration-200 hover:scale-[1.04] active:scale-[0.97] focus:outline-none focus-visible:ring-2 focus-visible:ring-white will-change-transform"
              style={{
                backgroundColor: displayedWorld.theme.accent,
                color: displayedWorld.theme.accentText,
              }}
            >
              {user ? "Order With Genie" : "Sign In & Order"}
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Bottom Interactive 5-World Selector Dock */}
        <div className="relative z-30 mx-auto mt-8 w-full max-w-6xl px-4 sm:px-8">
          <div className="flex flex-col items-center justify-between gap-4 md:flex-row">
            {/* Controls + Counter */}
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => goToWorld(activeIndex - 1)}
                aria-label="Previous dish"
                className="flex h-10 w-10 cursor-pointer items-center justify-center rounded-full border border-white/25 bg-black/35 text-white backdrop-blur-md transition duration-200 hover:bg-white/20 active:scale-95"
              >
                <ChevronLeft className="h-4 w-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => goToWorld(activeIndex + 1)}
                aria-label="Next dish"
                className="flex h-10 w-10 cursor-pointer items-center justify-center rounded-full border border-white/25 bg-black/35 text-white backdrop-blur-md transition duration-200 hover:bg-white/20 active:scale-95"
              >
                <ChevronRight className="h-4 w-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setAutoplayPaused((p) => !p);
                  setUserInteracted(false);
                }}
                aria-label={autoplayPaused ? "Resume slideshow" : "Pause slideshow"}
                className="flex h-10 w-10 cursor-pointer items-center justify-center rounded-full border border-white/20 bg-black/35 text-white/90 backdrop-blur-md transition duration-200 hover:bg-white/20 active:scale-95"
              >
                {autoplayPaused ? (
                  <Play className="h-3.5 w-3.5" aria-hidden="true" />
                ) : (
                  <Pause className="h-3.5 w-3.5" aria-hidden="true" />
                )}
              </button>
              <span className="ml-1 font-mono text-xs font-semibold text-white/90 tabular-nums">
                {String(activeIndex + 1).padStart(2, "0")} /{" "}
                {String(FOOD_WORLDS.length).padStart(2, "0")}
              </span>
            </div>

            {/* 5 Thumbnail Selector Dock */}
            <div className="flex items-center gap-2 sm:gap-3 overflow-x-auto max-w-full py-2 px-1.5">
              {FOOD_WORLDS.map((world, idx) => {
                const isActive = idx === activeIndex;
                return (
                  <button
                    key={world.id}
                    ref={(el) => {
                      dockBtnRefs.current[idx] = el;
                    }}
                    type="button"
                    onClick={() => goToWorld(idx)}
                    aria-pressed={isActive}
                    className={`group flex shrink-0 cursor-pointer items-center gap-2 rounded-full border p-1 pr-3 transition-all duration-300 ease-[cubic-bezier(0.34,1.56,0.64,1)] active:scale-95 ${
                      isActive
                        ? "-translate-y-1.5 scale-[1.06] bg-white text-neutral-950 border-white"
                        : "border-white/20 bg-black/35 text-white/85 hover:bg-white/15 hover:-translate-y-0.5"
                    }`}
                    style={
                      isActive
                        ? { boxShadow: `0 12px 28px -6px ${world.theme.glow}` }
                        : undefined
                    }
                  >
                    <img
                      src={world.image}
                      alt={world.shortName}
                      className={`h-8 w-8 rounded-full object-cover transition-transform duration-300 ${
                        isActive ? "scale-110" : "group-hover:scale-105"
                      }`}
                    />
                    <span className="text-[11px] font-bold whitespace-nowrap">
                      {world.shortName}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Progress Bar */}
          <div className="mt-4 h-1 w-full overflow-hidden rounded-full bg-white/15">
            <div
              key={`${progressKey}-${autoplayPaused || userInteracted || reducedMotion}`}
              className="h-full rounded-full transition-[width,background-color] duration-500 ease-out"
              style={{
                width: `${((activeIndex + 1) / FOOD_WORLDS.length) * 100}%`,
                backgroundColor: activeWorld.theme.accent,
              }}
            />
          </div>
        </div>
      </section>

      {/* SECTION 2: Editorial Menu Showcase */}
      <section id="menu" className="relative bg-[#110D0B] py-20 sm:py-28 px-5 sm:px-8">
        <div className="mx-auto max-w-7xl">
          <div className="mb-12 flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
            <div>
              <p className="text-xs font-bold uppercase tracking-[0.24em] text-amber-400">
                120 Restaurants · 3,000 Dishes · 6 Indian Cities
              </p>
              <h2 className="mt-2 font-display text-5xl sm:text-6xl uppercase tracking-wide text-white leading-none">
                Pick Your Craving
              </h2>
            </div>
            <p className="max-w-md text-sm text-white/75">
              Every card launches directly into Twiggy Genie with your dietary profile,
              allergen dictionary, and deterministic ETA engine automatically applied.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-6 md:grid-cols-12">
            {FOOD_WORLDS.map((world, idx) => {
              const spanClass =
                idx === 0
                  ? "md:col-span-7"
                  : idx === 1
                    ? "md:col-span-5"
                    : idx === 2
                      ? "md:col-span-5"
                      : idx === 3
                        ? "md:col-span-7"
                        : "md:col-span-12";

              return (
                <article
                  key={world.id}
                  data-reveal-card
                  className={`group relative overflow-hidden rounded-3xl border border-white/15 p-6 sm:p-8 flex flex-col sm:flex-row items-center justify-between gap-6 transition-transform duration-300 hover:-translate-y-1 ${spanClass}`}
                  style={{
                    background: `linear-gradient(135deg, ${world.theme.bg} 0%, ${world.theme.bgSecondary} 100%)`,
                  }}
                >
                  <div className="flex-1 space-y-3 text-left">
                    <div className="flex flex-wrap items-center gap-2 text-[11px] font-semibold">
                      <span className="rounded-full bg-black/30 px-2.5 py-1 text-white">
                        {world.city}
                      </span>
                      <span className="inline-flex items-center gap-1 rounded-full bg-black/30 px-2.5 py-1 text-white/90">
                        <Flame className="h-3 w-3 text-amber-300" aria-hidden="true" />
                        {world.spiceLabel}
                      </span>
                    </div>
                    <h3 className="font-display text-3xl sm:text-4xl uppercase tracking-wide text-white leading-tight">
                      {world.name}
                    </h3>
                    <p className="max-w-md text-xs sm:text-sm text-white/85 leading-relaxed">
                      {world.description}
                    </p>
                    <div className="flex flex-wrap items-center gap-3 pt-2">
                      <span className="font-display text-3xl text-white">₹{world.price}</span>
                      <button
                        type="button"
                        onClick={() => handleOpenAuth(world.geniePrompt)}
                        className="inline-flex cursor-pointer items-center gap-1.5 rounded-full px-4 py-2 text-xs font-extrabold transition-transform duration-150 group-hover:scale-[1.03]"
                        style={{
                          backgroundColor: world.theme.accent,
                          color: world.theme.accentText,
                        }}
                      >
                        Order in Genie
                        <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </div>

                  <div className="shrink-0">
                    <div className="h-44 w-44 sm:h-48 sm:w-48 overflow-hidden rounded-full shadow-2xl ring-2 ring-white/20 transition-transform duration-500 group-hover:scale-105 group-hover:rotate-3">
                      <img
                        src={world.image}
                        alt={world.alt}
                        loading="lazy"
                        className="h-full w-full object-cover"
                      />
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        </div>
      </section>

      {/* SECTION 3: Multi-Dish Combos & Group Orders */}
      <section id="combos" className="bg-[#18120F] py-20 sm:py-24 px-5 sm:px-8 border-t border-white/10">
        <div className="mx-auto max-w-7xl">
          <div className="mb-12 text-center">
            <p className="text-xs font-bold uppercase tracking-[0.24em] text-orange-400">
              Shareable Links · Automatic Cost Splits
            </p>
            <h2 className="mt-2 font-display text-5xl sm:text-6xl uppercase tracking-wide text-white leading-none">
              Combo Feasts &amp; Group Orders
            </h2>
          </div>

          <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
            {COMBO_OFFERS.map((combo) => (
              <article
                key={combo.id}
                data-reveal-card
                className="group relative overflow-hidden rounded-3xl border border-white/15 p-6 sm:p-7 flex flex-col justify-between gap-5 transition-transform duration-300 hover:-translate-y-1"
                style={{ backgroundColor: combo.bg }}
              >
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <span className="inline-block rounded-full bg-black/30 px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-white">
                      {combo.badge}
                    </span>
                    <h3 className="mt-3 font-display text-3xl uppercase tracking-wide text-white">
                      {combo.name}
                    </h3>
                    <p className="mt-1 text-xs font-medium text-white/85">{combo.itemsLabel}</p>
                  </div>
                  <span className="rounded-full bg-white/15 px-3 py-1 text-xs font-bold text-white whitespace-nowrap">
                    {combo.savings}
                  </span>
                </div>

                <div className="flex items-center justify-between gap-4 pt-2">
                  <div className="flex -space-x-4">
                    {combo.images.map((src, i) => (
                      <img
                        key={`${combo.id}-${i}`}
                        src={src}
                        alt=""
                        loading="lazy"
                        className="h-14 w-14 sm:h-16 sm:w-16 rounded-full object-cover ring-2 ring-black/40 shadow-lg transition-transform duration-300 group-hover:translate-x-1"
                      />
                    ))}
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
                    <span className="font-display text-3xl text-white">₹{combo.price}</span>
                    <button
                      type="button"
                      onClick={() => handleOpenAuth(combo.geniePrompt)}
                      className="inline-flex cursor-pointer items-center gap-1.5 rounded-full px-4 py-2 text-xs font-extrabold transition hover:brightness-105"
                      style={{ backgroundColor: combo.accent, color: combo.accentText }}
                    >
                      Launch
                      <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              </article>
            ))}
          </div>
        </div>
      </section>

      {/* SECTION 4: Brand Statement + AI/MCP Proof */}
      <section
        id="mcp"
        className="relative overflow-hidden bg-gradient-to-b from-[#0E0A09] via-[#170F0C] to-[#0B0908] py-24 px-5 sm:px-8 border-t border-white/10"
      >
        <div className="mx-auto max-w-7xl">
          <div data-manifesto className="mx-auto max-w-4xl text-center">
            <p className="text-xs font-bold uppercase tracking-[0.26em] text-amber-400">
              Engineered Like Production Commerce
            </p>
            <h2 className="mt-4 font-display text-5xl sm:text-7xl leading-[0.94] uppercase tracking-wide text-white">
              Life Is Too Short. Order Something Amazing &mdash; Safely.
            </h2>
            <p className="mx-auto mt-5 max-w-2xl text-sm sm:text-base text-white/80 leading-relaxed">
              Unlike prompt-only AI wrappers, every Twiggy Genie search, allergen block, cart
              mutation, and checkout confirmation is enforced in deterministic PostgreSQL &amp;
              MCP backend code.
            </p>
          </div>

          <div className="mt-14 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-6">
              <div className="mb-4 flex h-10 w-10 items-center justify-center rounded-xl bg-orange-500/20 text-orange-300">
                <Cpu className="h-5 w-5" aria-hidden="true" />
              </div>
              <h3 className="text-sm font-bold text-white">Stateless /mcp Server</h3>
              <p className="mt-2 text-xs leading-relaxed text-white/75">
                11 Zod v4 typed tools over Streamable HTTP — plug directly into Genie, Claude
                Desktop, or Cursor with per-user Bearer isolation.
              </p>
            </div>

            <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-6">
              <div className="mb-4 flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-500/20 text-emerald-300">
                <ShieldCheck className="h-5 w-5" aria-hidden="true" />
              </div>
              <h3 className="text-sm font-bold text-white">Code-Level Firewalls</h3>
              <p className="mt-2 text-xs leading-relaxed text-white/75">
                Jain/Veg/Egg diet gates, Hindi-English allergen synonym scanning, and OWASP
                prompt-injection scrubbing across all catalog text.
              </p>
            </div>

            <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-6">
              <div className="mb-4 flex h-10 w-10 items-center justify-center rounded-xl bg-sky-500/20 text-sky-300">
                <Mic className="h-5 w-5" aria-hidden="true" />
              </div>
              <h3 className="text-sm font-bold text-white">Hinglish, Voice &amp; Weather</h3>
              <p className="mt-2 text-xs leading-relaxed text-white/75">
                Code-mixed Hinglish intent parsing, cascaded STT/TTS voice ordering, and live
                Open-Meteo weather + IST meal recommendations.
              </p>
            </div>

            <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-6">
              <div className="mb-4 flex h-10 w-10 items-center justify-center rounded-xl bg-purple-500/20 text-purple-300">
                <Radio className="h-5 w-5" aria-hidden="true" />
              </div>
              <h3 className="text-sm font-bold text-white">Live SSE &amp; Group Splits</h3>
              <p className="mt-2 text-xs leading-relaxed text-white/75">
                Single-use 5m confirmation IDs, &gt;₹2,000 hard-gates, live PLACED → DELIVERED
                SSE updates, and shareable /group links.
              </p>
            </div>
          </div>

          <div className="mt-12 flex flex-col items-center justify-between gap-6 rounded-3xl border border-white/15 bg-gradient-to-r from-[#8A1F10] via-[#B45309] to-[#4D2B8A] p-8 sm:flex-row">
            <div className="space-y-1 text-center sm:text-left">
              <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2 text-[11px] font-bold uppercase tracking-wider text-white/90">
                <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                6 Cities · 120 Restaurants · 3,000 Dishes · 8 Injection Traps Neutralized
              </div>
              <h3 className="font-display text-3xl sm:text-4xl uppercase tracking-wide text-white">
                Ready To Order With Twiggy Genie?
              </h3>
            </div>
            <button
              type="button"
              onClick={() => handleOpenAuth()}
              className="inline-flex shrink-0 cursor-pointer items-center gap-2 rounded-full bg-white px-7 py-3.5 text-sm font-extrabold text-neutral-950 shadow-xl transition hover:scale-[1.03]"
            >
              {user ? "Launch Twiggy Genie" : "Sign In & Launch App"}
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      </section>

      {/* Bold Editorial Footer */}
      <footer className="border-t border-white/10 bg-[#080605] px-5 py-12 sm:px-8 text-white/75">
        <div className="mx-auto grid max-w-7xl grid-cols-1 gap-8 md:grid-cols-3">
          <div>
            <div className="flex items-center gap-2 text-white">
              <Sparkles className="h-5 w-5 text-amber-400" aria-hidden="true" />
              <span className="font-display text-2xl uppercase tracking-wider">Twiggy Genie</span>
            </div>
            <p className="mt-2 max-w-xs text-xs leading-relaxed text-white/65">
              Flavours Without Limits — AI-native food commerce backed by PostgreSQL, stateless
              MCP tools, and Firebase Google Sign-In.
            </p>
          </div>

          <div className="space-y-2 text-xs">
            <h4 className="font-bold uppercase tracking-wider text-white">Explore</h4>
            <div className="flex flex-col gap-1.5">
              <a href="#cravings" className="cursor-pointer hover:text-white">
                Signature Worlds
              </a>
              <a href="#menu" className="cursor-pointer hover:text-white">
                Pick Your Craving
              </a>
              <a href="#combos" className="cursor-pointer hover:text-white">
                Combo Feasts &amp; Group Orders
              </a>
              <button
                type="button"
                onClick={() => handleOpenAuth()}
                className="w-fit cursor-pointer text-left hover:text-white"
              >
                Sign In to Twiggy Genie
              </button>
            </div>
          </div>

          <div className="space-y-2 text-xs">
            <h4 className="font-bold uppercase tracking-wider text-white">Live Endpoints</h4>
            <p className="font-mono text-[11px] text-amber-300">/mcp · Streamable HTTP MCP v2</p>
            <p className="font-mono text-[11px] text-white/70">POST /api/eval/token</p>
            <p className="pt-1 text-white/60">
              Demo login: <code className="text-white/90">demo@twiggy.app</code> /{" "}
              <code className="text-white/90">demo1234</code>
            </p>
            <p className="text-[11px] text-white/50">
              <Users className="mr-1 inline h-3 w-3" aria-hidden="true" />
              Bengaluru · Mumbai · Delhi · Hyderabad · Chennai · Pune
            </p>
          </div>
        </div>

        <div className="mx-auto mt-10 flex max-w-7xl flex-wrap items-center justify-between gap-2 border-t border-white/10 pt-5 text-[11px] text-white/50">
          <span>Demo commerce experience — no real payments are processed.</span>
          <span>
            Weather data by{" "}
            <a
              href="https://open-meteo.com/"
              target="_blank"
              rel="noreferrer"
              className="underline hover:text-white/80"
            >
              Open-Meteo
            </a>{" "}
            (CC BY 4.0)
          </span>
        </div>
      </footer>

      {/* Sign-In Modal (redirects to /app on success) */}
      {authModalOpen && (
        <AuthProfileModal
          mode="auth"
          closable
          user={null}
          onClose={() => setAuthModalOpen(false)}
          onSuccess={handleAuthSuccess}
        />
      )}
    </div>
  );
}
