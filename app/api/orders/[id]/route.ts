import { NextResponse } from "next/server";
import { authenticateRequest } from "@/src/services/auth-service";
import { cancelOrder, trackOrder } from "@/src/services/commerce-service";

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await authenticateRequest(req);
  if (!auth.ok) {
    return NextResponse.json(
      { ok: false, error: { code: auth.code, message: auth.message } },
      { status: auth.status },
    );
  }

  const { id } = await context.params;
  const result = await trackOrder(auth.user, id);
  if (!result.ok) {
    return NextResponse.json(
      { ok: false, error: { code: result.code, message: result.message, hint: result.hint } },
      { status: result.status },
    );
  }

  return NextResponse.json({ ok: true, data: result.data });
}

export async function DELETE(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await authenticateRequest(req);
  if (!auth.ok) {
    return NextResponse.json(
      { ok: false, error: { code: auth.code, message: auth.message } },
      { status: auth.status },
    );
  }

  const { id } = await context.params;
  let reason: string | undefined;
  try {
    const body = (await req.json()) as { reason?: string };
    reason = body.reason;
  } catch {
    reason = undefined;
  }

  const result = await cancelOrder(auth.user, id, reason);
  if (!result.ok) {
    return NextResponse.json(
      { ok: false, error: { code: result.code, message: result.message, hint: result.hint } },
      { status: result.status },
    );
  }

  return NextResponse.json({ ok: true, data: result.data });
}
