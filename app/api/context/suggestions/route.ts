import { NextResponse } from "next/server";
import { getCityInfo, normalizeCity } from "@/src/domain/cities";
import type { WeatherOverride } from "@/src/domain/weather";
import { authenticateRequest } from "@/src/services/auth-service";
import { getContextualSuggestions } from "@/src/services/commerce-service";

const VALID_OVERRIDES = new Set<WeatherOverride>([
  "live",
  "monsoon_rain",
  "heatwave_38",
  "late_night",
]);

export async function GET(req: Request) {
  const auth = await authenticateRequest(req);
  if (!auth.ok) {
    return NextResponse.json(
      { ok: false, error: { code: auth.code, message: auth.message } },
      { status: auth.status },
    );
  }

  const sp = new URL(req.url).searchParams;
  const rawOverride = sp.get("override") ?? "live";
  const override: WeatherOverride = VALID_OVERRIDES.has(rawOverride as WeatherOverride)
    ? (rawOverride as WeatherOverride)
    : "live";

  const requestedCity = normalizeCity(sp.get("city"));
  const scopedUser = requestedCity
    ? {
        ...auth.user,
        city: requestedCity,
        lat: getCityInfo(requestedCity).lat,
        lng: getCityInfo(requestedCity).lng,
      }
    : auth.user;

  const result = await getContextualSuggestions(scopedUser, override);
  if (!result.ok) {
    return NextResponse.json(
      { ok: false, error: { code: result.code, message: result.message } },
      { status: result.status },
    );
  }

  return NextResponse.json({
    ok: true,
    data: result.data,
    meta: {
      user_city: scopedUser.city,
      applied_guardrails: result.applied_guardrails,
    },
  });
}
