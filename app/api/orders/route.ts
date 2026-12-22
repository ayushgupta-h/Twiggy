import { NextResponse } from "next/server";
import { z } from "zod";
import { authenticateRequest } from "@/src/services/auth-service";
import { listOrders, placeOrder, previewOrder } from "@/src/services/commerce-service";

const postOrderSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("preview"),
  }),
  z.object({
    action: z.literal("place"),
    confirmation_id: z.coerce.string().min(1),
    confirm_high_value: z.boolean().optional().default(false),
    delivery_address: z.string().min(1).max(300).optional(),
  }),
]);

export async function GET(req: Request) {
  const auth = await authenticateRequest(req);
  if (!auth.ok) {
    return NextResponse.json(
      { ok: false, error: { code: auth.code, message: auth.message } },
      { status: auth.status },
    );
  }

  const result = await listOrders(auth.user);
  return NextResponse.json(result);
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

  const parsed = postOrderSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        ok: false,
        error: {
          code: "VALIDATION_ERROR",
          message: "Expected { action: 'preview' } or { action: 'place', confirmation_id }.",
          issues: parsed.error.issues,
        },
      },
      { status: 400 },
    );
  }

  const result =
    parsed.data.action === "preview"
      ? await previewOrder(auth.user)
      : await placeOrder(auth.user, {
          confirmation_id: parsed.data.confirmation_id,
          confirm_high_value: parsed.data.confirm_high_value,
          delivery_address: parsed.data.delivery_address,
        });

  if (!result.ok) {
    return NextResponse.json(
      {
        ok: false,
        error: {
          code: result.code,
          message: result.message,
          hint: result.hint,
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
