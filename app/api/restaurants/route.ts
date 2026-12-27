import { NextResponse } from "next/server";
import { authenticateRequest } from "@/src/services/auth-service";
import { searchRestaurants } from "@/src/services/commerce-service";

function parseNumber(val: string | null): number | undefined {
  if (val === null || val.trim() === "") return undefined;
  const n = Number(val);
  return Number.isFinite(n) ? n : undefined;
}

export async function GET(req: Request) {
  const auth = await authenticateRequest(req);
  if (!auth.ok) {
    return NextResponse.json(
      { ok: false, error: { code: auth.code, message: auth.message } },
      { status: auth.status },
    );
  }

  const url = new URL(req.url);
  const sp = url.searchParams;
  const vegParam = sp.get("veg")?.trim().toLowerCase();
  const dietFromQuery =
    sp.get("diet") ??
    sp.get("diet_override") ??
    (vegParam === "true" || vegParam === "1" ? "veg" : undefined);

  const result = await searchRestaurants(auth.user, {
    query: sp.get("query") ?? sp.get("q") ?? undefined,
    cuisine: sp.get("cuisine") ?? undefined,
    city: sp.get("city") ?? undefined,
    diet_override: dietFromQuery,
    max_price: parseNumber(sp.get("max_price") ?? sp.get("price")),
    min_rating: parseNumber(sp.get("min_rating")),
    max_eta_mins: parseNumber(sp.get("max_eta_mins")),
    spice_level: parseNumber(sp.get("spice_level")),
    min_spice: parseNumber(sp.get("min_spice")),
    max_spice: parseNumber(sp.get("max_spice")),
    open_only: sp.get("open_only") === "false" ? false : true,
    sort_by:
      sp.get("sort_by") === "cheapest" ||
      sp.get("sort_by") === "rating" ||
      sp.get("sort_by") === "eta" ||
      sp.get("sort_by") === "relevance"
        ? (sp.get("sort_by") as "relevance" | "cheapest" | "rating" | "eta")
        : undefined,
    limit: parseNumber(sp.get("limit")),
  });

  if (!result.ok) {
    return NextResponse.json(
      { ok: false, error: { code: result.code, message: result.message, hint: result.hint } },
      { status: result.status },
    );
  }

  return NextResponse.json({
    ok: true,
    data: result.data,
    meta: {
      user_city: auth.user.city,
      applied_guardrails: result.applied_guardrails,
      warnings: result.warnings ?? [],
    },
  });
}
