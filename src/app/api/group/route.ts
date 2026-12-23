import { NextResponse } from 'next/server';
import { requireAuth } from '@/lib/auth';
import { createGroupOrder } from '@/lib/group-orders';
import { jsonError, readJsonBody } from '@/lib/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  try {
    const user = await requireAuth(req);
    const body = await readJsonBody(req);
    const group = await createGroupOrder(user, {
      restaurant_id: String(body.restaurant_id ?? ''),
      title: typeof body.title === 'string' ? body.title : undefined,
    });
    return NextResponse.json(
      {
        group,
        share_path: `/group/${group.code}`,
      },
      { status: 201 }
    );
  } catch (err) {
    return jsonError(err);
  }
}
