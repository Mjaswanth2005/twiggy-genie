import { requireAuth } from '@/lib/auth';
import { getChatHistory, getOrCreateChatSession, runGenieTurn } from '@/lib/agent';
import { jsonError, readJsonBody } from '@/lib/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  try {
    const user = await requireAuth(req);
    const url = new URL(req.url);
    const sid = url.searchParams.get('session_id');
    const session = await getOrCreateChatSession(user, sid);
    const messages = await getChatHistory(user, session.id);
    return Response.json({ session_id: session.id, messages });
  } catch (err) {
    return jsonError(err);
  }
}

export async function POST(req: Request) {
  try {
    const user = await requireAuth(req);
    const body = await readJsonBody(req);
    const message = typeof body.message === 'string' ? body.message.trim() : '';
    const sessionId = typeof body.session_id === 'string' ? body.session_id : null;

    if (!message) {
      return Response.json({ error: 'message is required', code: 'VALIDATION_ERROR' }, { status: 400 });
    }

    const encoder = new TextEncoder();
    const stream = new ReadableStream({
      async start(controller) {
        const send = (event: string, data: unknown) => {
          controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
        };
        try {
          await runGenieTurn(user, { message, session_id: sessionId }, (ev) => {
            send(ev.type, ev.payload);
          });
        } catch (err) {
          send('error', {
            message: err instanceof Error ? err.message : 'Agent error',
          });
        } finally {
          controller.close();
        }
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
