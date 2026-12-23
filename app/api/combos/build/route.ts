import { NextResponse } from "next/server";
import { z } from "zod";
import { authenticateRequest } from "@/src/services/auth-service";
import { buildSmartCombo } from "@/src/services/commerce-service";

const comboRequestSchema = z.object({
  max_budget: z.number().int().min(100).max(20000),
  max_spice: z.number().int().min(0).max(5).optional(),
  cuisine: z.string().max(80).optional(),
  city: z.string().max(80).optional(),
  diet_override: z.string().max(40).optional(),
  max_eta_mins: z.number().int().min(1).max(180).optional(),
  min_items: z.number().int().min(2).max(3).optional(),
  max_items: z.number().int().min(2).max(3).optional(),
  restaurant_id: z.coerce.string().min(1).optional(),
  limit: z.number().int().min(1).max(5).optional(),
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

  const parsed = comboRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        ok: false,
        error: {
          code: "VALIDATION_ERROR",
          message: "Invalid combo builder request.",
          issues: parsed.error.issues,
        },
      },
      { status: 400 },
    );
  }

  const res = await buildSmartCombo(auth.user, parsed.data);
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
