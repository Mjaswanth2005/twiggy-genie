import { NextResponse } from 'next/server';
import { requireAuth } from '@/lib/auth';
import { cancelOrder } from '@/lib/commerce';
import { jsonError } from '@/lib/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const user = await requireAuth(req);
    let reason: string | undefined;
    try {
      const body = (await req.json()) as Record<string, unknown>;
      reason = typeof body.reason === 'string' ? body.reason : undefined;
    } catch {
      reason = undefined;
    }
    const order = await cancelOrder(user, id, reason);
    return NextResponse.json({ order });
  } catch (err) {
    return jsonError(err);
  }
}
