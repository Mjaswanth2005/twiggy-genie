import { NextResponse } from 'next/server';
import { requireAuth } from '@/lib/auth';
import { trackOrder } from '@/lib/commerce';
import { jsonError } from '@/lib/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const user = await requireAuth(req);
    const order = await trackOrder(user, id);
    return NextResponse.json({ order });
  } catch (err) {
    return jsonError(err);
  }
}
