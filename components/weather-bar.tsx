"use client";

import { useEffect, useState } from "react";
import { CloudRain, Moon, Sparkles, Sun, Thermometer } from "lucide-react";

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
  weather: {
    city: string;
    condition: string;
    condition_label: string;
    temperature_c: number;
    meal_window: string;
    ist_time: string;
    attribution: string;
    source: string;
  };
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
  const [override, setOverride] = useState("live");
  const [data, setData] = useState<WeatherPayload | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    fetch(`/api/context/suggestions?override=${encodeURIComponent(override)}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((json: { ok?: boolean; data?: WeatherPayload } | null) => {
        if (active && json?.ok && json.data) {
          setData(json.data);
        }
      })
      .catch(() => {
        // graceful offline
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [city, override, refreshKey]);

  const icon =
    data?.weather.condition === "rain_storm" ? (
      <CloudRain className="h-3.5 w-3.5 text-sky-600" />
    ) : data?.weather.condition === "heatwave" ? (
      <Thermometer className="h-3.5 w-3.5 text-orange-600" />
    ) : data?.weather.meal_window === "Late Night" ? (
      <Moon className="h-3.5 w-3.5 text-indigo-600" />
    ) : (
      <Sun className="h-3.5 w-3.5 text-amber-500" />
    );

  return (
    <div className="border-t border-[rgba(61,36,21,0.12)] bg-[color:var(--cream)] px-4 py-2">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
        <div className="flex items-center gap-1.5 text-[11px] text-[rgba(61,36,21,0.75)]">
          {icon}
          <span className="font-bold text-[color:var(--brown)]">
            {data ? `${data.weather.city} · ${data.weather.condition_label}` : `${city} weather...`}
          </span>
          {data && (
            <span className="text-[rgba(61,36,21,0.55)]">
              · {data.weather.meal_window} ({data.weather.ist_time})
            </span>
          )}
        </div>
        <select
          aria-label="Demo weather override"
          value={override}
          onChange={(e) => setOverride(e.target.value)}
          className="rounded-full border border-[rgba(61,36,21,0.22)] bg-[#fffaf1] px-2.5 py-0.5 text-[11px] font-semibold text-[color:var(--brown)] focus:border-[color:var(--red)] focus:outline-none"
        >
          <option value="live">Live Weather</option>
          <option value="monsoon_rain">Monsoon Rain (Demo)</option>
          <option value="heatwave_38">38°C Heatwave (Demo)</option>
          <option value="late_night">Late Night (Demo)</option>
        </select>
      </div>

      <div className="flex flex-wrap gap-1.5">
        {loading && !data && (
          <span className="text-[11px] text-[rgba(61,36,21,0.5)]">Loading safe picks...</span>
        )}
        {(data?.suggestions ?? []).map((s) => (
          <button
            key={s.dish_id}
            type="button"
            onClick={() => onPickSuggestion(s.prompt)}
            title={s.rationale}
            className="flex items-center gap-1.5 rounded-full border border-[rgba(61,36,21,0.18)] bg-[#fffaf1] px-2.5 py-1 text-[11px] text-[color:var(--brown)] hover:border-[color:var(--red)] hover:bg-[color:var(--cream-soft)] transition cursor-pointer"
          >
            <Sparkles className="h-3 w-3 text-[color:var(--orange)] shrink-0" />
            <span className="font-semibold truncate max-w-[160px]">{s.dish_name}</span>
            <span className="text-[rgba(61,36,21,0.55)]">₹{s.price}</span>
            <span className="text-[10px] font-bold text-[color:var(--teal)]">{s.eta_mins}m</span>
          </button>
        ))}
      </div>
    </div>
  );
}
