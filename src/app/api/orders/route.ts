import { NextResponse } from 'next/server';
import { requireAuth } from '@/lib/auth';
import { listOrders, placeOrder } from '@/lib/commerce';
import { jsonError, readJsonBody } from '@/lib/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  try {
    const user = await requireAuth(req);
    const orders = await listOrders(user);
    return NextResponse.json({ orders });
  } catch (err) {
    return jsonError(err);
  }
}

export async function POST(req: Request) {
  try {
    const user = await requireAuth(req);
    const body = await readJsonBody(req);
    const order = await placeOrder(user, {
      confirmation_id: String(body.confirmation_id ?? ''),
      confirm_high_value: Boolean(body.confirm_high_value),
      high_value_token: typeof body.high_value_token === 'string' ? body.high_value_token : undefined,
    });
    return NextResponse.json({ order }, { status: 201 });
  } catch (err) {
    return jsonError(err);
  }
}
