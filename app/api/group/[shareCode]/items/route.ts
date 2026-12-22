import { NextResponse } from "next/server";
import { z } from "zod";
import { addGroupItem, authenticateGroupActor } from "@/src/services/group-service";

const itemSchema = z.object({
  dish_id: z.coerce.string().min(1),
  quantity: z.number().int().min(0).max(50),
  mode: z.enum(["add", "set"]).optional().default("add"),
  special_instructions: z.string().max(240).optional(),
});

export async function POST(
  req: Request,
  context: { params: Promise<{ shareCode: string }> },
) {
  const { shareCode } = await context.params;
  const auth = await authenticateGroupActor(req, shareCode);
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
      { ok: false, error: { code: "INVALID_JSON", message: "Invalid JSON body." } },
      { status: 400 },
    );
  }

  const parsed = itemSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, error: { code: "VALIDATION_ERROR", message: "Invalid group item payload." } },
      { status: 400 },
    );
  }

  const result = await addGroupItem(auth.session, auth.actor, parsed.data);
  if (!result.ok) {
    return NextResponse.json(
      { ok: false, error: { code: result.code, message: result.message, hint: result.hint } },
      { status: result.status },
    );
  }

  return NextResponse.json({
    ok: true,
    data: result.data,
    meta: { warnings: result.warnings ?? [] },
  });
}
