import { NextResponse } from "next/server";
import { z } from "zod";
import { TOKEN_COOKIE_NAME } from "@/src/domain/auth";
import { loginUser } from "@/src/services/auth-service";

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

export async function POST(req: Request) {
  if (!process.env.DATABASE_URL) {
    return NextResponse.json(
      {
        ok: false,
        error: {
          code: "DATABASE_NOT_CONFIGURED",
          message:
            "DATABASE_URL is not set in .env.local yet. Use 'Continue with Google' or Firebase Email/Password auth, or add a PostgreSQL DATABASE_URL.",
        },
      },
      { status: 503 },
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

  const parsed = loginSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        ok: false,
        error: {
          code: "VALIDATION_ERROR",
          message: "Invalid login payload.",
          issues: parsed.error.issues,
        },
      },
      { status: 400 },
    );
  }

  const result = await loginUser(parsed.data.email, parsed.data.password);
  if (!result.ok) {
    return NextResponse.json(
      { ok: false, error: { code: result.code, message: result.message } },
      { status: result.status },
    );
  }

  const res = NextResponse.json({
    ok: true,
    data: {
      user: result.user,
      token: result.token,
      expires_at: result.expiresAt,
    },
  });

  res.cookies.set(TOKEN_COOKIE_NAME, result.token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    expires: new Date(result.expiresAt),
  });

  return res;
}
