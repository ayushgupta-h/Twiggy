import { NextResponse } from "next/server";
import { z } from "zod";
import { createEvalUserAndToken } from "@/src/services/auth-service";

const evalTokenSchema = z.object({
  diet: z.string().optional().default("veg"),
  allergens: z.array(z.string()).optional().default([]),
  city: z.string().min(1).max(60).optional().default("Bengaluru"),
  budget: z.number().int().min(0).max(100000).optional().default(500),
  name: z.string().min(1).max(120).optional(),
  address: z.string().min(1).max(300).optional(),
  lat: z.number().min(-90).max(90).optional(),
  lng: z.number().min(-180).max(180).optional(),
});

export async function POST(req: Request) {
  const configuredSecret = process.env.EVAL_TOKEN_SECRET?.trim();
  if (configuredSecret) {
    const provided = req.headers.get("x-eval-secret");
    if (provided !== configuredSecret) {
      return NextResponse.json(
        { ok: false, error: { code: "FORBIDDEN", message: "Invalid or missing x-eval-secret header." } },
        { status: 403 },
      );
    }
  }

  let body: unknown = {};
  const text = await req.text();
  if (text.trim().length > 0) {
    try {
      body = JSON.parse(text);
    } catch {
      return NextResponse.json(
        { ok: false, error: { code: "INVALID_JSON", message: "Request body must be valid JSON." } },
        { status: 400 },
      );
    }
  }

  const parsed = evalTokenSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        ok: false,
        error: {
          code: "VALIDATION_ERROR",
          message: "Invalid eval token request payload.",
          issues: parsed.error.issues,
        },
      },
      { status: 400 },
    );
  }

  const issued = await createEvalUserAndToken(parsed.data);
  return NextResponse.json(issued, { status: 200 });
}
