import { NextResponse } from "next/server";
import { z } from "zod";
import { authenticateRequest } from "@/src/services/auth-service";
import { findDishSwaps } from "@/src/services/commerce-service";

const swapRequestSchema = z.object({
  dish_id: z.coerce.string().min(1).optional(),
  dish_query: z.string().max(120).optional(),
  goal: z.enum(["less_spicy", "spicier", "cheaper", "faster", "similar_safe"]),
  max_spice: z.number().int().min(0).max(5).optional(),
  max_price: z.number().int().min(0).max(20000).optional(),
  same_restaurant_only: z.boolean().optional(),
  limit: z.number().int().min(1).max(10).optional(),
});

export async function POST(req: Request) {
  const auth = await authenticateRequest(req);
  if (!auth.ok) {
    return NextResponse.json(
      { ok: false, error: { code: auth.code, message: auth.message } },
      { status: auth.status },
    );
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json(
      { ok: false, error: { code: "INVALID_JSON", message: "Request body must be valid JSON." } },
      { status: 400 },
    );
  }

  const parsed = swapRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        ok: false,
        error: {
          code: "VALIDATION_ERROR",
          message: "Invalid dish swap request.",
          issues: parsed.error.issues,
        },
      },
      { status: 400 },
    );
  }

  const res = await findDishSwaps(auth.user, parsed.data);
  if (!res.ok) {
    return NextResponse.json(
      { ok: false, error: { code: res.code, message: res.message, hint: res.hint } },
      { status: res.status },
    );
  }

  return NextResponse.json({
    ok: true,
    data: res.data,
    meta: {
      user_city: auth.user.city,
      applied_guardrails: res.applied_guardrails ?? [],
      warnings: res.warnings ?? [],
    },
  });
}
