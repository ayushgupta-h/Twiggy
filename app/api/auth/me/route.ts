import { NextResponse } from "next/server";
import { authenticateRequest } from "@/src/services/auth-service";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const auth = await authenticateRequest(req);
  if (!auth.ok) {
    return NextResponse.json(
      { ok: false, error: { code: auth.code, message: auth.message } },
      { status: auth.status, headers: { "Cache-Control": "no-store" } },
    );
  }

  return NextResponse.json(
    {
      ok: true,
      data: {
        user: auth.user,
        scopes: auth.scopes,
      },
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
