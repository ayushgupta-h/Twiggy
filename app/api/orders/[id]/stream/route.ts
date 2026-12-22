import { authenticateRequest } from "@/src/services/auth-service";
import { trackOrder } from "@/src/services/commerce-service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await authenticateRequest(req);
  if (!auth.ok) {
    return new Response(
      JSON.stringify({ ok: false, error: { code: auth.code, message: auth.message } }),
      {
        status: auth.status,
        headers: { "Content-Type": "application/json" },
      },
    );
  }

  const { id } = await context.params;
  const initial = await trackOrder(auth.user, id);
  if (!initial.ok) {
    return new Response(
      JSON.stringify({
        ok: false,
        error: { code: initial.code, message: initial.message, hint: initial.hint },
      }),
      {
        status: initial.status,
        headers: { "Content-Type": "application/json" },
      },
    );
  }

  const encoder = new TextEncoder();
  let intervalId: ReturnType<typeof setInterval> | null = null;
  let closed = false;
  let lastSnapshot = "";

  const stream = new ReadableStream({
    start(controller) {
      const sendEvent = (event: string, payload: unknown) => {
        if (closed) return;
        controller.enqueue(
          encoder.encode(`event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`),
        );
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

      lastSnapshot = JSON.stringify({
        status: initial.data.status,
        eta_remaining_mins: initial.data.eta_remaining_mins,
      });
      sendEvent("status", initial.data);

      if (initial.data.status === "DELIVERED" || initial.data.status === "CANCELLED") {
        cleanup();
        return;
      }

      intervalId = setInterval(async () => {
        if (closed || req.signal.aborted) {
          cleanup();
          return;
        }
        try {
          const next = await trackOrder(auth.user, id);
          if (!next.ok) {
            sendEvent("error", { code: next.code, message: next.message });
            cleanup();
            return;
          }
          const sig = JSON.stringify({
            status: next.data.status,
            eta_remaining_mins: next.data.eta_remaining_mins,
          });
          if (sig !== lastSnapshot) {
            lastSnapshot = sig;
            sendEvent("status", next.data);
          } else {
            controller.enqueue(encoder.encode(": keepalive\n\n"));
          }
          if (next.data.status === "DELIVERED" || next.data.status === "CANCELLED") {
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
