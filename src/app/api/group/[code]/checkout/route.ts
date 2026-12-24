import { NextResponse } from 'next/server';
import { requireAuth } from '@/lib/auth';
import { checkoutGroupOrderToHostCart } from '@/lib/group-orders';
import { jsonError } from '@/lib/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(
  req: Request,
  context: { params: Promise<{ code: string }> }
) {
  try {
    const user = await requireAuth(req);
    const { code } = await context.params;
    const result = await checkoutGroupOrderToHostCart(user, code);
    return NextResponse.json(result);
  } catch (err) {
    return jsonError(err);
  }
}
