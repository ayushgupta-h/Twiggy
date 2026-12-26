"use client";

import { useEffect, useState } from "react";

interface SuggestionItem {
  dish_id: string;
  dish_name: string;
  restaurant_name: string;
  price: number;
  eta_mins: number;
  rationale: string;
  prompt: string;
}

interface WeatherPayload {
  suggestions: SuggestionItem[];
}

export function WeatherBar({
  city,
  onPickSuggestion,
  refreshKey,
}: {
  city: string;
  onPickSuggestion: (prompt: string) => void;
  refreshKey: number;
}) {
  const [suggestions, setSuggestions] = useState<SuggestionItem[]>([]);

  useEffect(() => {
    let active = true;
    fetch("/api/context/suggestions?override=live")
      .then((res) => (res.ok ? res.json() : null))
      .then((json: { ok?: boolean; data?: WeatherPayload } | null) => {
        if (active && json?.ok && json.data) {
          setSuggestions(json.data.suggestions ?? []);
        }
      })
      .catch(() => {
        // graceful offline
      });
    return () => {
      active = false;
    };
  }, [city, refreshKey]);

  if (suggestions.length === 0) return null;

  return (
    <div className="mb-2.5 flex flex-wrap items-center justify-center gap-2">
      {suggestions.map((s) => (
        <button
          key={s.dish_id}
          type="button"
          onClick={() => onPickSuggestion(s.prompt)}
          title={s.rationale}
          className="rounded-full border border-[rgba(61,36,21,0.15)] bg-[#fffaf1] px-3 py-1 text-[11.5px] font-semibold text-[color:var(--brown)] shadow-[0_1px_3px_rgba(80,40,10,0.04)] hover:border-[color:var(--red)]/50 hover:bg-white transition cursor-pointer"
        >
          {s.dish_name}
        </button>
      ))}
    </div>
  );
}
