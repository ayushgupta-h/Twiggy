import { NextResponse } from "next/server";
import { z } from "zod";
import { normalizeDiet } from "@/src/domain/guardrails";
import { authenticateRequest } from "@/src/services/auth-service";
import { getCityAllergyImpact } from "@/src/services/commerce-service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const impactSchema = z.object({
  city: z.string().min(1).max(60).optional(),
  diet: z.string().optional(),
  allergens: z.array(z.string()).default([]),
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
      {
        ok: false,
        error: { code: "INVALID_JSON", message: "Request body must be valid JSON." },
      },
      { status: 400 },
    );
  }

  const parsed = impactSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        ok: false,
        error: {
          code: "VALIDATION_ERROR",
          message: "Invalid allergy impact payload.",
          issues: parsed.error.issues,
        },
      },
      { status: 400 },
    );
  }

  const data = await getCityAllergyImpact({
    city: parsed.data.city ?? auth.user.city,
    diet: parsed.data.diet ? normalizeDiet(parsed.data.diet) : auth.user.diet,
    allergens: parsed.data.allergens,
  });

  return NextResponse.json({ ok: true, data });
}
