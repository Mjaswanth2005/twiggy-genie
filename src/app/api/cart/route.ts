import { NextResponse } from 'next/server';
import { requireAuth } from '@/lib/auth';
import { addToCart, clearCart, viewCart } from '@/lib/commerce';
import { jsonError, readJsonBody } from '@/lib/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  try {
    const user = await requireAuth(req);
    const cart = await viewCart(user);
    return NextResponse.json({ cart });
  } catch (err) {
    return jsonError(err);
  }
}

export async function POST(req: Request) {
  try {
    const user = await requireAuth(req);
    const body = await readJsonBody(req);
    const action =
      body.action === 'set' || body.action === 'remove' || body.action === 'add'
        ? body.action
        : 'add';
    const cart = await addToCart(user, {
      dish_id: String(body.dish_id ?? ''),
      quantity: body.quantity !== undefined ? Number(body.quantity) : 1,
      action,
      replace_restaurant: Boolean(body.replace_restaurant),
      replace_dish_id: typeof body.replace_dish_id === 'string' ? body.replace_dish_id : undefined,
    });
    return NextResponse.json({ cart });
  } catch (err) {
    return jsonError(err);
  }
}

export async function DELETE(req: Request) {
  try {
    const user = await requireAuth(req);
    const cart = await clearCart(user);
    return NextResponse.json({ cart });
  } catch (err) {
    return jsonError(err);
  }
}
