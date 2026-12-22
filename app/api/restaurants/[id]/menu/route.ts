import { NextResponse } from "next/server";
import { authenticateRequest } from "@/src/services/auth-service";
import { getMenu } from "@/src/services/commerce-service";

function parseNumber(val: string | null): number | undefined {
  if (val === null || val.trim() === "") return undefined;
  const n = Number(val);
  return Number.isFinite(n) ? n : undefined;
}

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await authenticateRequest(req);
  if (!auth.ok) {
    return NextResponse.json(
      { ok: false, error: { code: auth.code, message: auth.message } },
      { status: auth.status },
    );
  }

  const { id } = await context.params;
  const sp = new URL(req.url).searchParams;
  const result = await getMenu(auth.user, {
    restaurant_id: id,
    query: sp.get("query") ?? sp.get("q") ?? undefined,
    max_price: parseNumber(sp.get("max_price")),
    spice_level: parseNumber(sp.get("spice_level")),
    min_spice: parseNumber(sp.get("min_spice")),
    max_spice: parseNumber(sp.get("max_spice")),
    include_blocked: sp.get("include_blocked") === "true",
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
