import { after, NextResponse } from "next/server";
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

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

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

  // Case 1: Direct Postgres available (local dev or Render backend)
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
      // Fall through to verified Firebase-only session
    }
  }

  // Case 2: Vercel frontend proxying to Render backend (fast timeout, non-blocking warmup)
  const backendUrl = process.env.BACKEND_URL?.trim().replace(/\/+$/, "");
  if (backendUrl) {
    try {
      const upstream = await fetch(`${backendUrl}/api/auth/firebase`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(parsed.data),
        cache: "no-store",
        signal: AbortSignal.timeout(3500),
      });
      if (upstream.ok) {
        const json = (await upstream.json()) as {
          ok?: boolean;
          data?: { user?: unknown; token?: string; expires_at?: string };
        };
        if (json.ok && json.data?.user) {
          const res = NextResponse.json(json, { status: 200 });
          res.cookies.set(FIREBASE_SESSION_COOKIE_NAME, parsed.data.idToken, {
            ...cookieBase,
            maxAge: 3600,
          });
          if (json.data.token && json.data.expires_at) {
            res.cookies.set(TOKEN_COOKIE_NAME, json.data.token, {
              ...cookieBase,
              expires: new Date(json.data.expires_at),
            });
          }
          return res;
        }
      }
    } catch {
      // Render is cold-starting or timed out — complete login immediately below
    }

    // Wake and sync Render in the background without delaying the user's redirect
    const payload = JSON.stringify(parsed.data);
    after(async () => {
      try {
        await fetch(`${backendUrl}/api/auth/firebase`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: payload,
          cache: "no-store",
          signal: AbortSignal.timeout(30000),
        });
      } catch {
        // ignore background sync failure; next API request retries via cookie
      }
    });
  }

  // Case 3: Immediate verified Firebase session fallback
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
