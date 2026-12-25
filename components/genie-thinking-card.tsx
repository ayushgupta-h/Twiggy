"use client";

import { useEffect, useId, useState } from "react";
import { Sparkle } from "@/components/landing/Sparkle";

function formatDietLabel(diet: string): string {
  switch (diet.toLowerCase()) {
    case "veg":
      return "Veg";
    case "jain":
      return "Jain";
    case "eggetarian":
      return "Eggetarian";
    case "nonveg":
      return "Non-Veg";
    default:
      return diet;
  }
}

export function getThinkingStatusCopy(
  activeTool: string | null,
  city: string,
  diet: string,
  tick: number,
): string {
  const safeCity = city || "your city";
  const dietLabel = formatDietLabel(diet || "veg");

  if (activeTool) {
    switch (activeTool) {
      case "search_restaurants":
        return `Genie is scouting open kitchens in ${safeCity}...`;
      case "get_menu":
        return "Genie is scanning the live menu & allergens...";
      case "add_to_cart":
        return `Genie is verifying ${dietLabel} & allergen firewalls...`;
      case "view_cart":
        return "Genie is reconciling cart totals & 5% GST...";
      case "preview_order":
        return "Genie is minting your single-use confirmation...";
      case "place_order":
        return "Genie is locking your order with the kitchen...";
      case "build_meal_combo":
        return "Genie is building a budget-safe meal combo...";
      case "track_order":
        return "Genie is checking live kitchen telemetry...";
      case "get_contextual_suggestions":
        return `Genie is matching live ${safeCity} weather & meal time...`;
      case "cancel_order":
        return "Genie is checking the cancellation window...";
      case "create_group_order":
      case "get_group_cart":
        return "Genie is syncing the group order cart...";
      default:
        return `Genie is calling /mcp (${activeTool})...`;
    }
  }

  switch (tick % 4) {
    case 0:
      return "Genie is working on the reply.";
    case 1:
      return `Scouting open kitchens in ${safeCity}...`;
    case 2:
      return `Checking ${dietLabel} & allergen firewalls...`;
    default:
      return "Reconciling live ETAs & 5% GST...";
  }
}

export function GenieThinkingCard({
  city,
  diet,
  activeTool = null,
}: {
  city: string;
  diet: string;
  activeTool?: string | null;
}) {
  const rawId = useId();
  const filterId = `twiggy-sticker-${rawId.replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const [tick, setTick] = useState(0);

  useEffect(() => {
    const id = window.setInterval(() => {
      setTick((prev) => prev + 1);
    }, 2200);
    return () => window.clearInterval(id);
  }, []);

  const dietLabel = formatDietLabel(diet || "veg");
  const statusCopy = getThinkingStatusCopy(activeTool, city, diet, tick);
  const badgeText = activeTool
    ? `/mcp · ${activeTool}`
    : `TWIGGY GENIE · ${city || "Bengaluru"} · ${dietLabel}`;

  return (
    <div
      role="status"
      aria-live="polite"
      className="w-full max-w-[460px] rounded-[24px] border border-[rgba(61,36,21,0.14)] bg-[#fffaf1] p-2.5 shadow-[0_12px_28px_rgba(80,40,10,0.11)] sm:p-3"
    >
      <div
        className="relative flex items-center gap-4 overflow-hidden rounded-[18px] px-5 py-5 ring-1 ring-inset ring-white/15 sm:gap-5 sm:px-6 sm:py-5"
        style={{
          background:
            "radial-gradient(circle at 26% 42%, #ff7638 0%, #e8341c 48%, #c9140a 100%)",
        }}
      >
        {/* Subtle ambient sparkles */}
        <Sparkle
          className="absolute right-4 top-3 opacity-80"
          color="#f8eedd"
          size={16}
          delay={0.2}
        />
        <Sparkle
          className="absolute bottom-3 right-6 opacity-75"
          color="#e9ba3f"
          size={12}
          delay={0.9}
        />

        {/* Bespoke Twiggy Genie retro rubber-hose food-bag mascot */}
        <div className="relative shrink-0">
          <svg
            viewBox="0 0 132 138"
            className="h-[106px] w-[100px] sm:h-[114px] sm:w-[106px]"
            aria-hidden="true"
          >
            <defs>
              <filter
                id={filterId}
                x="-22%"
                y="-22%"
                width="144%"
                height="144%"
                colorInterpolationFilters="sRGB"
              >
                <feMorphology
                  in="SourceAlpha"
                  operator="dilate"
                  radius="4"
                  result="dilated"
                />
                <feFlood floodColor="#fffaf1" floodOpacity="1" result="cream" />
                <feComposite
                  in="cream"
                  in2="dilated"
                  operator="in"
                  result="stickerOutline"
                />
                <feDropShadow
                  in="stickerOutline"
                  dx="0"
                  dy="3"
                  stdDeviation="2"
                  floodColor="#3d1008"
                  floodOpacity="0.22"
                  result="shadowedSticker"
                />
                <feMerge>
                  <feMergeNode in="shadowedSticker" />
                  <feMergeNode in="SourceGraphic" />
                </feMerge>
              </filter>
            </defs>

            <g filter={`url(#${filterId})`}>
              {/* Thought swirl / warm aroma spiral above upper-left */}
              <g className="genie-swirl" style={{ transformOrigin: "34px 25px" }}>
                <path
                  d="M39 39 C35 35, 38 30, 42 30 C45 30, 46 33, 43 35"
                  fill="none"
                  stroke="#3d2415"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                />
                <path
                  d="M28 29 C20 26, 20 15, 30 13 C41 11, 47 20, 40 26 C35 30, 29 27, 29 22 C29 18, 34 17, 36 20 C38 22, 36 25, 33 24"
                  fill="#fffaf1"
                  stroke="#3d2415"
                  strokeWidth="2.6"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <path
                  d="M17 18 C20 13, 27 9, 34 9"
                  fill="none"
                  stroke="#3d2415"
                  strokeWidth="2"
                  strokeLinecap="round"
                />
              </g>

              {/* Main floating rubber-hose delivery bag body */}
              <g className="genie-bob" style={{ transformOrigin: "66px 76px" }}>
                {/* Motion lines left & right */}
                <path
                  d="M25 68 C21 73, 21 80, 25 85"
                  fill="none"
                  stroke="#3d2415"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                />
                <path
                  d="M19 72 C17 75, 17 78, 19 81"
                  fill="none"
                  stroke="#3d2415"
                  strokeWidth="2"
                  strokeLinecap="round"
                />
                <path
                  d="M107 66 C111 71, 111 78, 107 83"
                  fill="none"
                  stroke="#3d2415"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                />
                <path
                  d="M113 70 C115 73, 115 76, 113 79"
                  fill="none"
                  stroke="#3d2415"
                  strokeWidth="2"
                  strokeLinecap="round"
                />

                {/* Legs */}
                <path
                  d="M55 103 C55 111, 55 116, 54 120"
                  fill="none"
                  stroke="#3d2415"
                  strokeWidth="2.8"
                  strokeLinecap="round"
                />
                <path
                  d="M73 103 C73 111, 74 116, 75 120"
                  fill="none"
                  stroke="#3d2415"
                  strokeWidth="2.8"
                  strokeLinecap="round"
                />

                {/* Retro rounded sneakers */}
                <path
                  d="M42 124 C42 118, 50 116, 58 119 C60 120, 61 124, 59 126 C53 127, 45 127, 42 124 Z"
                  fill="#fffaf1"
                  stroke="#3d2415"
                  strokeWidth="2.6"
                  strokeLinejoin="round"
                />
                <path
                  d="M68 126 C66 123, 68 118, 76 117 C84 116, 90 120, 89 125 C84 127, 74 127, 68 126 Z"
                  fill="#fffaf1"
                  stroke="#3d2415"
                  strokeWidth="2.6"
                  strokeLinejoin="round"
                />
                {/* Sneaker red accent stripes */}
                <path
                  d="M46 124 L56 124"
                  stroke="#e31c1c"
                  strokeWidth="2"
                  strokeLinecap="round"
                />
                <path
                  d="M72 123.5 L84 123"
                  stroke="#e31c1c"
                  strokeWidth="2"
                  strokeLinecap="round"
                />

                {/* Back bag handle */}
                <path
                  d="M54 45 C55 28, 76 28, 77 45"
                  fill="none"
                  stroke="#3d2415"
                  strokeWidth="2.6"
                  strokeLinecap="round"
                />

                {/* Paper food-delivery bag torso (angled 3D look) */}
                {/* Side gusset */}
                <path
                  d="M42 46 L52 44 L50 104 L38 100 Z"
                  fill="#f4e6d0"
                  stroke="#3d2415"
                  strokeWidth="2.6"
                  strokeLinejoin="round"
                />
                <path
                  d="M44 46 L43 101"
                  fill="none"
                  stroke="#3d2415"
                  strokeWidth="1.6"
                  strokeLinecap="round"
                  opacity="0.35"
                />
                {/* Front panel */}
                <path
                  d="M50 44 L91 49 L86 105 L48 104 Z"
                  fill="#fffaf1"
                  stroke="#3d2415"
                  strokeWidth="2.6"
                  strokeLinejoin="round"
                />
                {/* Slight folded top lip */}
                <path
                  d="M50 44 L91 49 L89 55 L49 50 Z"
                  fill="#f8eedd"
                  stroke="#3d2415"
                  strokeWidth="2"
                  strokeLinejoin="round"
                />

                {/* Front bag handle */}
                <path
                  d="M61 48 C63 32, 81 33, 81 50"
                  fill="none"
                  stroke="#3d2415"
                  strokeWidth="2.6"
                  strokeLinecap="round"
                />
                <path
                  d="M65 48 C66 37, 77 38, 77 49"
                  fill="none"
                  stroke="#f4e6d0"
                  strokeWidth="2"
                  strokeLinecap="round"
                />

                {/* Small Twiggy red seal dot on lower-right corner */}
                <circle cx="77" cy="94" r="4.5" fill="#e31c1c" stroke="#3d2415" strokeWidth="1.8" />
                <path
                  d="M75 94 L79 94 M77 92 L77 96"
                  stroke="#fffaf1"
                  strokeWidth="1.3"
                  strokeLinecap="round"
                />

                {/* Cute closed thinking eyes (u u) */}
                <path
                  d="M56 68 C57 73, 62 73, 63 68"
                  fill="none"
                  stroke="#3d2415"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                />
                <path
                  d="M71 70 C72 75, 77 75, 78 70"
                  fill="none"
                  stroke="#3d2415"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                />
                {/* Subtle thinking mouth */}
                <path
                  d="M64 77.5 Q67.5 79 71 77"
                  fill="none"
                  stroke="#3d2415"
                  strokeWidth="2"
                  strokeLinecap="round"
                />
                {/* Subtle blush ovals */}
                <ellipse cx="56" cy="76" rx="3.2" ry="1.8" fill="#ff9e7a" opacity="0.7" />
                <ellipse cx="78" cy="78" rx="3.2" ry="1.8" fill="#ff9e7a" opacity="0.7" />

                {/* Left cartoon arm waving thoughtfully */}
                <path
                  d="M40 76 C31 76, 29 85, 34 90"
                  fill="none"
                  stroke="#3d2415"
                  strokeWidth="2.6"
                  strokeLinecap="round"
                />
                {/* Left gloved hand */}
                <path
                  d="M34 89 C30 89, 28 94, 31 96 C33 98, 37 97, 38 94 C39 92, 37 89, 34 89 Z"
                  fill="#fffaf1"
                  stroke="#3d2415"
                  strokeWidth="2.4"
                  strokeLinejoin="round"
                />

                {/* Right rubber-hose arm bent up to chin */}
                <path
                  d="M88 76 C99 77, 102 89, 95 94 C89 98, 82 95, 76 87"
                  fill="none"
                  stroke="#3d2415"
                  strokeWidth="2.6"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                {/* Right gloved thinking hand resting near chin */}
                <path
                  d="M66 83 C66 79, 71 79, 72 82 C75 81, 78 84, 75 88 C72 91, 66 90, 63 87 C61 85, 63 82, 66 83 Z"
                  fill="#fffaf1"
                  stroke="#3d2415"
                  strokeWidth="2.4"
                  strokeLinejoin="round"
                />
                {/* Little finger curl */}
                <path
                  d="M68 85 C70 85, 72 85, 73 84"
                  fill="none"
                  stroke="#3d2415"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                />
              </g>
            </g>
          </svg>
        </div>

        {/* Right side display typography & live MCP status */}
        <div className="relative z-10 min-w-0 flex-1 pr-2">
          <div className="font-display text-[23px] leading-tight tracking-tight text-[#fffaf1] drop-shadow-[0_2px_6px_rgba(61,16,8,0.22)] sm:text-[26px]">
            Thinking
            <span className="genie-dot" style={{ animationDelay: "0s" }}>
              .
            </span>
            <span className="genie-dot" style={{ animationDelay: "0.2s" }}>
              .
            </span>
            <span className="genie-dot" style={{ animationDelay: "0.4s" }}>
              .
            </span>
          </div>

          <p className="mt-1 text-[13px] font-medium leading-snug text-[#fffaf1]/92 sm:text-[14px]">
            {statusCopy}
          </p>

          <div className="mt-3 inline-flex max-w-full items-center gap-1.5 rounded-full bg-[#3d2415]/25 px-2.5 py-0.5 text-[10px] font-extrabold uppercase tracking-[0.1em] text-[#f8eedd]">
            <span
              className="h-1.5 w-1.5 shrink-0 rounded-full bg-[color:var(--yellow)] animate-pulse"
              aria-hidden="true"
            />
            <span className="truncate">{badgeText}</span>
          </div>
        </div>
      </div>
    </div>
  );
}
