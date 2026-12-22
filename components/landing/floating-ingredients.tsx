"use client";

import type { FloatingIngredientSpec } from "@/src/data/landing-worlds";

function IngredientGlyph({
  kind,
  color,
  size,
}: {
  kind: FloatingIngredientSpec["kind"];
  color: string;
  size: number;
}) {
  switch (kind) {
    case "leaf":
      return (
        <svg width={size} height={size} viewBox="0 0 36 36" fill="none" aria-hidden="true">
          <path
            d="M29 7C18 7 8 15 7 29C21 28 29 18 29 7Z"
            fill={color}
            fillOpacity="0.92"
          />
          <path
            d="M9 27C14 21 19 16 26 10"
            stroke="#0A0A0A"
            strokeOpacity="0.25"
            strokeWidth="1.5"
            strokeLinecap="round"
          />
        </svg>
      );
    case "spice":
      return (
        <svg width={size} height={size} viewBox="0 0 36 36" fill="none" aria-hidden="true">
          <path
            d="M8 28C11 19 19 10 28 8"
            stroke={color}
            strokeWidth="4.5"
            strokeLinecap="round"
          />
          <circle cx="28" cy="8" r="2.5" fill={color} />
        </svg>
      );
    case "seed":
      return (
        <svg width={size} height={size} viewBox="0 0 28 28" fill="none" aria-hidden="true">
          <ellipse cx="14" cy="14" rx="5.5" ry="10" fill={color} fillOpacity="0.95" />
        </svg>
      );
    case "ring":
      return (
        <svg width={size} height={size} viewBox="0 0 40 40" fill="none" aria-hidden="true">
          <circle
            cx="20"
            cy="20"
            r="14"
            stroke={color}
            strokeWidth="4.5"
            strokeOpacity="0.88"
          />
        </svg>
      );
    case "droplet":
      return (
        <svg width={size} height={size} viewBox="0 0 30 30" fill="none" aria-hidden="true">
          <path
            d="M15 3C15 3 6 13.5 6 19.5C6 24.47 10.03 28 15 28C19.97 28 24 24.47 24 19.5C24 13.5 15 3 15 3Z"
            fill={color}
            fillOpacity="0.92"
          />
        </svg>
      );
    case "petal":
      return (
        <svg width={size} height={size} viewBox="0 0 36 36" fill="none" aria-hidden="true">
          <path
            d="M18 4C24.5 9 28 16 25 24C23 29 18 32 18 32C18 32 13 29 11 24C8 16 11.5 9 18 4Z"
            fill={color}
            fillOpacity="0.9"
          />
        </svg>
      );
  }
}

export function FloatingIngredients({
  ingredients,
  layerFilter,
  parallax,
}: {
  ingredients: FloatingIngredientSpec[];
  layerFilter: "bg" | "fg";
  parallax: { x: number; y: number };
}) {
  const items = ingredients.filter((item) =>
    layerFilter === "bg" ? item.layer === "bg" : item.layer !== "bg",
  );

  return (
    <div
      className={`pointer-events-none absolute inset-0 overflow-hidden ${
        layerFilter === "bg" ? "z-10" : "z-25"
      }`}
      aria-hidden="true"
    >
      {items.map((item, idx) => {
        const depth = item.layer === "bg" ? 8 : item.layer === "mid" ? 18 : 30;
        const tx = parallax.x * depth;
        const ty = parallax.y * depth;
        const visibilityClass = item.mobileVisible ? "block" : "hidden md:block";
        const blurClass = item.layer === "bg" ? "blur-[1px] opacity-65" : "opacity-95";
        const floatClass = idx % 2 === 0 ? "animate-float-slow" : "animate-float-reverse";

        return (
          <div
            key={item.id}
            className={`absolute ${visibilityClass} ${blurClass} transition-transform duration-300 ease-out`}
            style={{
              left: `${item.x}%`,
              top: `${item.y}%`,
              transform: `translate3d(${tx}px, ${ty}px, 0) rotate(${item.rotate}deg)`,
            }}
          >
            <div
              data-ingredient-piece
              data-ix={item.x}
              data-iy={item.y}
              className="will-change-transform"
            >
              <div
                className={floatClass}
                style={{ animationDuration: `${item.duration}s` }}
              >
                <IngredientGlyph kind={item.kind} color={item.color} size={item.size} />
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
