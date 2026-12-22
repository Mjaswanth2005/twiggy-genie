import { requireAuth } from '@/lib/auth';
import { trackOrder } from '@/lib/commerce';
import { jsonError } from '@/lib/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * G3: Live order tracking pushed over SSE.
 * Read-only poll over single-engine reconciled order status; closes cleanly
 * after DELIVERED/CANCELLED or 55s so EventSource reconnects without timeout errors.
 */
export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const user = await requireAuth(req);
    // Validate ownership up front
    const initial = await trackOrder(user, id);

    const encoder = new TextEncoder();
    let timer: ReturnType<typeof setInterval> | null = null;
    let lastStatus = initial.status;
    let lastEventCount = initial.events.length;
    const started = Date.now();

    const stream = new ReadableStream({
      start(controller) {
        const send = (event: string, data: unknown) => {
          controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
        };

        send('status', { order: initial });

        if (initial.status === 'DELIVERED' || initial.status === 'CANCELLED') {
          controller.close();
          return;
        }

        timer = setInterval(async () => {
          try {
            if (req.signal.aborted || Date.now() - started > 55_000) {
              if (timer) clearInterval(timer);
              controller.close();
              return;
            }
            const current = await trackOrder(user, id);
            if (current.status !== lastStatus || current.events.length !== lastEventCount) {
              lastStatus = current.status;
              lastEventCount = current.events.length;
              send('status', { order: current });
            } else {
              controller.enqueue(encoder.encode(`: ping\n\n`));
            }
            if (current.status === 'DELIVERED' || current.status === 'CANCELLED') {
              if (timer) clearInterval(timer);
              controller.close();
            }
          } catch {
            if (timer) clearInterval(timer);
            try {
              controller.close();
            } catch {
              // already closed
            }
          }
        }, 2500);
      },
      cancel() {
        if (timer) clearInterval(timer);
      },
    });

    return new Response(stream, {
      headers: {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no',
      },
    });
  } catch (err) {
    return jsonError(err);
  }
}
