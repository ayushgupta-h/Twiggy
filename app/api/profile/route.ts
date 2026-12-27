import { NextResponse } from "next/server";
import { z } from "zod";
import { authenticateRequest, updateUserProfile } from "@/src/services/auth-service";

export const dynamic = "force-dynamic";

const updateProfileSchema = z.object({
  name: z.string().min(1).max(120).optional(),
  city: z.string().min(1).max(60).optional(),
  address: z.string().min(1).max(300).optional(),
  lat: z.number().min(-90).max(90).optional(),
  lng: z.number().min(-180).max(180).optional(),
  diet: z.string().optional(),
  allergens: z.array(z.string()).optional(),
  default_budget: z.number().int().min(0).max(100000).optional(),
});

export async function GET(req: Request) {
  const auth = await authenticateRequest(req);
  if (!auth.ok) {
    return NextResponse.json(
      { ok: false, error: { code: auth.code, message: auth.message } },
      { status: auth.status },
    );
  }

  return NextResponse.json(
    { ok: true, data: { profile: auth.user } },
    { headers: { "Cache-Control": "no-store" } },
  );
}

export async function PATCH(req: Request) {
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

  const parsed = updateProfileSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        ok: false,
        error: {
          code: "VALIDATION_ERROR",
          message: "Invalid profile update payload.",
          issues: parsed.error.issues,
        },
      },
      { status: 400 },
    );
  }

  const updated = await updateUserProfile(auth.user.id, auth.userRow, parsed.data);
  return NextResponse.json(
    { ok: true, data: { profile: updated } },
    { headers: { "Cache-Control": "no-store" } },
  );
}
