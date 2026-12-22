import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json({
    ok: true,
    service: "twiggy-backend",
    db_configured: Boolean(process.env.DATABASE_URL),
    firebase_configured: Boolean(process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID),
    timestamp: new Date().toISOString(),
  });
}
