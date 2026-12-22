import { NextResponse } from "next/server";
import { getGroupCart } from "@/src/services/group-service";

export async function GET(
  _req: Request,
  context: { params: Promise<{ shareCode: string }> },
) {
  const { shareCode } = await context.params;
  const result = await getGroupCart(shareCode);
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
