import { NextResponse } from "next/server";
import { z } from "zod";
import { authenticateRequest } from "@/src/services/auth-service";
import { createGroupSession } from "@/src/services/group-service";

const createSchema = z.object({
  restaurant_id: z.coerce.string().min(1),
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
      { ok: false, error: { code: "INVALID_JSON", message: "Invalid JSON body." } },
      { status: 400 },
    );
  }

  const parsed = createSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, error: { code: "VALIDATION_ERROR", message: "restaurant_id is required." } },
      { status: 400 },
    );
  }

  const result = await createGroupSession(auth.user, parsed.data.restaurant_id);
  if (!result.ok) {
    return NextResponse.json(
      { ok: false, error: { code: result.code, message: result.message, hint: result.hint } },
      { status: result.status },
    );
  }

  return NextResponse.json({ ok: true, data: result.data }, { status: 201 });
}
