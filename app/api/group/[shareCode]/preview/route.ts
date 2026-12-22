import { NextResponse } from "next/server";
import { authenticateRequest } from "@/src/services/auth-service";
import { previewGroupOrder } from "@/src/services/group-service";

export async function POST(
  req: Request,
  context: { params: Promise<{ shareCode: string }> },
) {
  const auth = await authenticateRequest(req);
  if (!auth.ok) {
    return NextResponse.json(
      { ok: false, error: { code: auth.code, message: auth.message } },
      { status: auth.status },
    );
  }

  const { shareCode } = await context.params;
  const result = await previewGroupOrder(auth.user, shareCode);
  if (!result.ok) {
    return NextResponse.json(
      { ok: false, error: { code: result.code, message: result.message, hint: result.hint } },
      { status: result.status },
    );
  }

  return NextResponse.json({
    ok: true,
    data: result.data,
    meta: { warnings: result.warnings ?? [] },
  });
}
