import { NextResponse } from "next/server";
import { z } from "zod";
import { authenticateRequest } from "@/src/services/auth-service";
import { addToCart, clearCart, viewCart } from "@/src/services/commerce-service";

const addToCartSchema = z.object({
  dish_id: z.coerce.string().min(1),
  quantity: z.number().int().min(0).max(50),
  mode: z.enum(["add", "set"]).optional().default("add"),
  replace_dish_id: z.coerce.string().min(1).optional(),
  special_instructions: z.string().max(240).optional(),
});

export async function GET(req: Request) {
  const auth = await authenticateRequest(req);
  if (!auth.ok) {
    return NextResponse.json(
      { ok: false, error: { code: auth.code, message: auth.message } },
      { status: auth.status },
    );
  }

  const result = await viewCart(auth.user);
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

  const parsed = addToCartSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        ok: false,
        error: {
          code: "VALIDATION_ERROR",
          message: "Invalid cart update payload.",
          issues: parsed.error.issues,
        },
      },
      { status: 400 },
    );
  }

  const result = await addToCart(auth.user, parsed.data);
  if (!result.ok) {
    return NextResponse.json(
      {
        ok: false,
        error: {
          code: result.code,
          message: result.message,
          hint: result.hint,
          safe_alternatives: result.safe_alternatives,
        },
      },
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

export async function DELETE(req: Request) {
  const auth = await authenticateRequest(req);
  if (!auth.ok) {
    return NextResponse.json(
      { ok: false, error: { code: auth.code, message: auth.message } },
      { status: auth.status },
    );
  }

  const result = await clearCart(auth.user);
  return NextResponse.json(result);
}
