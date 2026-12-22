import { NextResponse } from "next/server";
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

  const rawOverride = new URL(req.url).searchParams.get("override") ?? "live";
  const override: WeatherOverride = VALID_OVERRIDES.has(rawOverride as WeatherOverride)
    ? (rawOverride as WeatherOverride)
    : "live";

  const result = await getContextualSuggestions(auth.user, override);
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
      user_city: auth.user.city,
      applied_guardrails: result.applied_guardrails,
    },
  });
}
