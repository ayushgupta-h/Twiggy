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
    <div className="border-t border-[rgba(61,36,21,0.12)] bg-[color:var(--cream)] px-4 py-2">
      <div className="flex flex-wrap gap-1.5">
        {suggestions.map((s) => (
          <button
            key={s.dish_id}
            type="button"
            onClick={() => onPickSuggestion(s.prompt)}
            title={s.rationale}
            className="rounded-full border border-[rgba(61,36,21,0.18)] bg-[#fffaf1] px-3 py-1 text-[11px] font-semibold text-[color:var(--brown)] hover:border-[color:var(--red)] hover:bg-[color:var(--cream-soft)] transition cursor-pointer"
          >
            {s.dish_name}
          </button>
        ))}
      </div>
    </div>
  );
}
