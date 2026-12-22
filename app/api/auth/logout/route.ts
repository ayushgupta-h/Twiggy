import { NextResponse } from "next/server";
import { extractBearerToken, TOKEN_COOKIE_NAME } from "@/src/domain/auth";
import { FIREBASE_SESSION_COOKIE_NAME } from "@/src/lib/firebase/verify-token";
import { revokeToken } from "@/src/services/auth-service";

export async function POST(req: Request) {
  const token = extractBearerToken(req);
  if (token && process.env.DATABASE_URL) {
    try {
      await revokeToken(token);
    } catch {
      // ignore if DB isn't configured yet
    }
  }

  const clearOpts = {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 0,
  };

  const res = NextResponse.json({ ok: true, data: { logged_out: true } });
  res.cookies.set(TOKEN_COOKIE_NAME, "", clearOpts);
  res.cookies.set(FIREBASE_SESSION_COOKIE_NAME, "", clearOpts);
  return res;
}
