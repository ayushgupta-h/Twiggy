import { getCityInfo } from "./cities";

export type WeatherOverride = "live" | "monsoon_rain" | "heatwave_38" | "late_night";

export type WeatherCondition = "rain_storm" | "heatwave" | "cool" | "pleasant";

export type MealWindow =
  | "Breakfast"
  | "Lunch"
  | "Evening Chai"
  | "Dinner"
  | "Late Night"
  | "Anytime";

export interface WeatherContext {
  city: string;
  source: "open_meteo" | "cache" | "override" | "fallback";
  override: WeatherOverride;
  temperature_c: number;
  apparent_temperature_c: number;
  precipitation_mm: number;
  weather_code: number;
  condition: WeatherCondition;
  condition_label: string;
  meal_window: MealWindow;
  ist_time: string;
  boost_cuisines: string[];
  boost_keywords: string[];
  attribution: string;
  fetched_at: string;
}

const CACHE_TTL_MS = 15 * 60 * 1000;
const weatherCache = new Map<string, { expiresAt: number; data: Omit<WeatherContext, "override" | "meal_window" | "ist_time" | "boost_cuisines" | "boost_keywords"> }>();

export const OPEN_METEO_ATTRIBUTION = "Weather data by Open-Meteo (CC BY 4.0)";

export function getIstHourMinute(now: Date = new Date()): {
  hour: number;
  minute: number;
  label: string;
} {
  const formatter = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
  const label = formatter.format(now);
  const [hStr, mStr] = label.split(":");
  const hour = Number.parseInt(hStr ?? "12", 10);
  const minute = Number.parseInt(mStr ?? "0", 10);
  return { hour: hour === 24 ? 0 : hour, minute, label: `${label} IST` };
}

export function getMealWindow(hour: number, minute: number): MealWindow {
  const totalMins = hour * 60 + minute;
  if (totalMins >= 6 * 60 && totalMins < 11 * 60) return "Breakfast";
  if (totalMins >= 11 * 60 + 30 && totalMins < 15 * 60 + 30) return "Lunch";
  if (totalMins >= 16 * 60 && totalMins < 19 * 60 + 30) return "Evening Chai";
  if (totalMins >= 19 * 60 + 30 && totalMins < 23 * 60) return "Dinner";
  if (totalMins >= 23 * 60 || totalMins < 4 * 60) return "Late Night";
  return "Anytime";
}

export function classifyWmoWeather(
  code: number,
  temperatureC: number,
  precipitationMm: number,
): { condition: WeatherCondition; label: string } {
  if (
    precipitationMm > 0.2 ||
    (code >= 51 && code <= 67) ||
    (code >= 80 && code <= 82) ||
    (code >= 95 && code <= 99)
  ) {
    return { condition: "rain_storm", label: "Rain / Monsoon" };
  }
  if (temperatureC >= 34) {
    return { condition: "heatwave", label: `Hot (${Math.round(temperatureC)}°C)` };
  }
  if (temperatureC < 23) {
    return { condition: "cool", label: `Cool (${Math.round(temperatureC)}°C)` };
  }
  return { condition: "pleasant", label: `Pleasant (${Math.round(temperatureC)}°C)` };
}

export function getContextualBoosts(
  condition: WeatherCondition,
  mealWindow: MealWindow,
): { cuisines: string[]; keywords: string[] } {
  const cuisines = new Set<string>();
  const keywords = new Set<string>();

  if (condition === "rain_storm") {
    ["Street Food", "South Indian", "Chinese", "Biryani"].forEach((c) => cuisines.add(c));
    ["pav bhaji", "vada pav", "pani puri", "sambar", "fried rice", "noodles", "khichdi", "upma", "dosa"].forEach(
      (k) => keywords.add(k),
    );
  } else if (condition === "heatwave") {
    ["Healthy", "Desserts", "South Indian"].forEach((c) => cuisines.add(c));
    ["salad", "fruit", "custard", "rasmalai", "lemon rice", "sprouts", "quinoa", "idli", "bhel"].forEach(
      (k) => keywords.add(k),
    );
  } else if (condition === "cool") {
    ["North Indian", "Biryani", "Chinese", "South Indian"].forEach((c) => cuisines.add(c));
    ["biryani", "makhani", "paratha", "rogan josh", "masala", "manchurian", "dosa", "khichdi"].forEach(
      (k) => keywords.add(k),
    );
  } else {
    ["South Indian", "North Indian", "Biryani", "Healthy"].forEach((c) => cuisines.add(c));
  }

  switch (mealWindow) {
    case "Breakfast":
      ["South Indian", "Healthy"].forEach((c) => cuisines.add(c));
      ["dosa", "idli", "vada", "upma", "paratha", "sprouts"].forEach((k) => keywords.add(k));
      break;
    case "Lunch":
      ["North Indian", "Biryani", "South Indian", "Healthy"].forEach((c) => cuisines.add(c));
      ["thali", "biryani", "rice", "salad", "khichdi", "dal"].forEach((k) => keywords.add(k));
      break;
    case "Evening Chai":
      ["Street Food", "Desserts", "South Indian"].forEach((c) => cuisines.add(c));
      ["pav", "bhel", "puri", "dabeli", "chikki", "vada", "chaat", "gulab jamun"].forEach((k) =>
        keywords.add(k),
      );
      break;
    case "Dinner":
      ["North Indian", "Biryani", "Chinese", "Seafood"].forEach((c) => cuisines.add(c));
      ["biryani", "paneer", "dal", "curry", "noodles", "fried rice", "paratha"].forEach((k) =>
        keywords.add(k),
      );
      break;
    case "Late Night":
      ["Biryani", "Chinese", "Desserts", "Street Food"].forEach((c) => cuisines.add(c));
      ["biryani", "fried rice", "noodles", "pav bhaji", "gulab jamun", "rasmalai"].forEach((k) =>
        keywords.add(k),
      );
      break;
    default:
      break;
  }

  return {
    cuisines: Array.from(cuisines),
    keywords: Array.from(keywords),
  };
}

export async function getCityWeather(
  city: string,
  override: WeatherOverride = "live",
  now: Date = new Date(),
): Promise<WeatherContext> {
  const info = getCityInfo(city);
  const ist = getIstHourMinute(now);
  let mealWindow = getMealWindow(ist.hour, ist.minute);

  if (override === "monsoon_rain") {
    const boosts = getContextualBoosts("rain_storm", mealWindow);
    return {
      city: info.name,
      source: "override",
      override,
      temperature_c: 24,
      apparent_temperature_c: 25,
      precipitation_mm: 8.4,
      weather_code: 63,
      condition: "rain_storm",
      condition_label: "Monsoon Rain (Demo)",
      meal_window: mealWindow,
      ist_time: ist.label,
      boost_cuisines: boosts.cuisines,
      boost_keywords: boosts.keywords,
      attribution: OPEN_METEO_ATTRIBUTION,
      fetched_at: now.toISOString(),
    };
  }

  if (override === "heatwave_38") {
    const boosts = getContextualBoosts("heatwave", mealWindow);
    return {
      city: info.name,
      source: "override",
      override,
      temperature_c: 38,
      apparent_temperature_c: 41,
      precipitation_mm: 0,
      weather_code: 0,
      condition: "heatwave",
      condition_label: "38°C Heatwave (Demo)",
      meal_window: mealWindow,
      ist_time: ist.label,
      boost_cuisines: boosts.cuisines,
      boost_keywords: boosts.keywords,
      attribution: OPEN_METEO_ATTRIBUTION,
      fetched_at: now.toISOString(),
    };
  }

  if (override === "late_night") {
    mealWindow = "Late Night";
    const boosts = getContextualBoosts("cool", mealWindow);
    return {
      city: info.name,
      source: "override",
      override,
      temperature_c: 21,
      apparent_temperature_c: 20,
      precipitation_mm: 0,
      weather_code: 1,
      condition: "cool",
      condition_label: "Cool Late Night (Demo)",
      meal_window: mealWindow,
      ist_time: "00:30 IST",
      boost_cuisines: boosts.cuisines,
      boost_keywords: boosts.keywords,
      attribution: OPEN_METEO_ATTRIBUTION,
      fetched_at: now.toISOString(),
    };
  }

  const cached = weatherCache.get(info.name);
  if (cached && cached.expiresAt > Date.now()) {
    const boosts = getContextualBoosts(cached.data.condition, mealWindow);
    return {
      ...cached.data,
      source: "cache",
      override: "live",
      meal_window: mealWindow,
      ist_time: ist.label,
      boost_cuisines: boosts.cuisines,
      boost_keywords: boosts.keywords,
    };
  }

  try {
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${info.lat}&longitude=${info.lng}&current=temperature_2m,apparent_temperature,precipitation,weather_code&timezone=Asia/Kolkata`;
    const res = await fetch(url, { signal: AbortSignal.timeout(4000) });
    if (!res.ok) {
      throw new Error(`Open-Meteo HTTP ${res.status}`);
    }
    const payload = (await res.json()) as {
      current?: {
        temperature_2m?: number;
        apparent_temperature?: number;
        precipitation?: number;
        weather_code?: number;
      };
    };
    const temp = payload.current?.temperature_2m ?? 28;
    const apparent = payload.current?.apparent_temperature ?? temp;
    const precip = payload.current?.precipitation ?? 0;
    const code = payload.current?.weather_code ?? 0;
    const classified = classifyWmoWeather(code, temp, precip);

    const baseData = {
      city: info.name,
      source: "open_meteo" as const,
      temperature_c: temp,
      apparent_temperature_c: apparent,
      precipitation_mm: precip,
      weather_code: code,
      condition: classified.condition,
      condition_label: classified.label,
      attribution: OPEN_METEO_ATTRIBUTION,
      fetched_at: now.toISOString(),
    };

    weatherCache.set(info.name, {
      expiresAt: Date.now() + CACHE_TTL_MS,
      data: baseData,
    });

    const boosts = getContextualBoosts(baseData.condition, mealWindow);
    return {
      ...baseData,
      override: "live",
      meal_window: mealWindow,
      ist_time: ist.label,
      boost_cuisines: boosts.cuisines,
      boost_keywords: boosts.keywords,
    };
  } catch {
    const classified = classifyWmoWeather(1, 28, 0);
    const boosts = getContextualBoosts(classified.condition, mealWindow);
    return {
      city: info.name,
      source: "fallback",
      override: "live",
      temperature_c: 28,
      apparent_temperature_c: 29,
      precipitation_mm: 0,
      weather_code: 1,
      condition: classified.condition,
      condition_label: "Pleasant (Fallback)",
      meal_window: mealWindow,
      ist_time: ist.label,
      boost_cuisines: boosts.cuisines,
      boost_keywords: boosts.keywords,
      attribution: OPEN_METEO_ATTRIBUTION,
      fetched_at: now.toISOString(),
    };
  }
}

export function clearWeatherCache(): void {
  weatherCache.clear();
}
