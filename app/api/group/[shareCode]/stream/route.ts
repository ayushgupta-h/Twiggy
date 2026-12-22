import { getGroupCart } from "@/src/services/group-service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  req: Request,
  context: { params: Promise<{ shareCode: string }> },
) {
  const { shareCode } = await context.params;
  const initial = await getGroupCart(shareCode);
  if (!initial.ok) {
    return new Response(
      JSON.stringify({ ok: false, error: { code: initial.code, message: initial.message } }),
      { status: initial.status, headers: { "Content-Type": "application/json" } },
    );
  }

  const encoder = new TextEncoder();
  let intervalId: ReturnType<typeof setInterval> | null = null;
  let closed = false;
  let lastSig = "";

  const stream = new ReadableStream({
    start(controller) {
      const send = (event: string, data: unknown) => {
        if (closed) return;
        controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
      };

      const cleanup = () => {
        if (closed) return;
        closed = true;
        if (intervalId) {
          clearInterval(intervalId);
          intervalId = null;
        }
        try {
          controller.close();
        } catch {
          // already closed
        }
      };

      req.signal.addEventListener("abort", cleanup);

      lastSig = JSON.stringify({
        status: initial.data.status,
        items: initial.data.items.map((i) => `${i.id}:${i.quantity}`),
        participants: initial.data.participants.map((p) => p.participant_id),
      });
      send("group", initial.data);

      intervalId = setInterval(async () => {
        if (closed || req.signal.aborted) {
          cleanup();
          return;
        }
        try {
          const next = await getGroupCart(shareCode);
          if (!next.ok) {
            cleanup();
            return;
          }
          const sig = JSON.stringify({
            status: next.data.status,
            items: next.data.items.map((i) => `${i.id}:${i.quantity}`),
            participants: next.data.participants.map((p) => p.participant_id),
          });
          if (sig !== lastSig) {
            lastSig = sig;
            send("group", next.data);
          } else {
            controller.enqueue(encoder.encode(": keepalive\n\n"));
          }
          if (next.data.status === "ORDERED") {
            cleanup();
          }
        } catch {
          cleanup();
        }
      }, 2000);
    },
    cancel() {
      closed = true;
      if (intervalId) {
        clearInterval(intervalId);
        intervalId = null;
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
