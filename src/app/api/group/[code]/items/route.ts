import { NextResponse } from 'next/server';
import { addGroupOrderItem, removeGroupOrderItem } from '@/lib/group-orders';
import { jsonError, readJsonBody } from '@/lib/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(
  req: Request,
  context: { params: Promise<{ code: string }> }
) {
  try {
    const { code } = await context.params;
    const body = await readJsonBody(req);
    const group = await addGroupOrderItem(code, {
      member_name: String(body.member_name ?? ''),
      member_diet: typeof body.member_diet === 'string' ? body.member_diet : undefined,
      member_allergens: Array.isArray(body.member_allergens)
        ? body.member_allergens.filter((x): x is string => typeof x === 'string')
        : undefined,
      dish_id: String(body.dish_id ?? ''),
      quantity: body.quantity !== undefined ? Number(body.quantity) : 1,
    });
    return NextResponse.json({ group }, { status: 201 });
  } catch (err) {
    return jsonError(err);
  }
}

export async function DELETE(
  req: Request,
  context: { params: Promise<{ code: string }> }
) {
  try {
    const { code } = await context.params;
    const url = new URL(req.url);
    const itemId = url.searchParams.get('item_id') ?? '';
    const group = await removeGroupOrderItem(code, itemId);
    return NextResponse.json({ group });
  } catch (err) {
    return jsonError(err);
  }
}
