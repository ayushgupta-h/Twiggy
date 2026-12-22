import { NextResponse } from "next/server";
import { z } from "zod";
import { joinGroupSession } from "@/src/services/group-service";

const joinSchema = z.object({
  display_name: z.string().min(1).max(60),
  diet: z.string().optional().default("veg"),
  allergens: z.array(z.string()).optional().default([]),
});

export async function POST(
  req: Request,
  context: { params: Promise<{ shareCode: string }> },
) {
  const { shareCode } = await context.params;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json(
      { ok: false, error: { code: "INVALID_JSON", message: "Invalid JSON body." } },
      { status: 400 },
    );
  }

  const parsed = joinSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, error: { code: "VALIDATION_ERROR", message: "display_name is required." } },
      { status: 400 },
    );
  }

  const result = await joinGroupSession(shareCode, {
    displayName: parsed.data.display_name,
    diet: parsed.data.diet,
    allergens: parsed.data.allergens,
  });

  if (!result.ok) {
    return NextResponse.json(
      { ok: false, error: { code: result.code, message: result.message, hint: result.hint } },
      { status: result.status },
    );
  }

  return NextResponse.json({ ok: true, data: result.data }, { status: 201 });
}
