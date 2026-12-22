import { NextResponse } from "next/server";
import { z } from "zod";
import { TOKEN_COOKIE_NAME } from "@/src/domain/auth";
import {
  FIREBASE_SESSION_COOKIE_NAME,
  verifyFirebaseIdToken,
} from "@/src/lib/firebase/verify-token";
import {
  buildFallbackFirebaseUser,
  syncFirebaseUserAndIssueToken,
} from "@/src/services/auth-service";

const firebaseAuthSchema = z.object({
  idToken: z.string().min(10),
  profile: z
    .object({
      name: z.string().min(1).max(120).optional(),
      city: z.string().min(1).max(60).optional(),
      diet: z.string().optional(),
      allergens: z.array(z.string()).optional(),
      default_budget: z.number().int().min(0).max(100000).optional(),
    })
    .optional(),
});

export async function POST(req: Request) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json(
      { ok: false, error: { code: "INVALID_JSON", message: "Request body must be valid JSON." } },
      { status: 400 },
    );
  }

  const parsed = firebaseAuthSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        ok: false,
        error: {
          code: "VALIDATION_ERROR",
          message: "Invalid Firebase auth payload.",
          issues: parsed.error.issues,
        },
      },
      { status: 400 },
    );
  }

  const verified = await verifyFirebaseIdToken(parsed.data.idToken);
  if (!verified) {
    return NextResponse.json(
      {
        ok: false,
        error: {
          code: "INVALID_FIREBASE_TOKEN",
          message: "Invalid or expired Firebase ID token.",
        },
      },
      { status: 401 },
    );
  }

  const cookieBase = {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
    path: "/",
  };

  if (process.env.DATABASE_URL) {
    try {
      const synced = await syncFirebaseUserAndIssueToken(
        { uid: verified.uid, email: verified.email, name: verified.name },
        parsed.data.profile,
      );
      const res = NextResponse.json({
        ok: true,
        data: {
          user: synced.user,
          token: synced.token,
          expires_at: synced.expiresAt,
        },
      });
      res.cookies.set(FIREBASE_SESSION_COOKIE_NAME, parsed.data.idToken, {
        ...cookieBase,
        maxAge: 3600,
      });
      res.cookies.set(TOKEN_COOKIE_NAME, synced.token, {
        ...cookieBase,
        expires: new Date(synced.expiresAt),
      });
      return res;
    } catch {
      // Keep Firebase Auth session active even if PostgreSQL is unreachable
    }
  }

  const fallback = buildFallbackFirebaseUser(
    { uid: verified.uid, email: verified.email, name: verified.name },
    parsed.data.profile,
  );
  const res = NextResponse.json({
    ok: true,
    data: {
      user: fallback,
    },
  });
  res.cookies.set(FIREBASE_SESSION_COOKIE_NAME, parsed.data.idToken, {
    ...cookieBase,
    maxAge: 3600,
  });
  return res;
}
