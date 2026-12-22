import { NextResponse } from 'next/server';
import { requireAuth } from '@/lib/auth';
import { getUserUsualOrders } from '@/lib/commerce';
import { jsonError } from '@/lib/http';
import { toPublicUser } from '@/lib/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  try {
    const user = await requireAuth(req);
    const usuals = await getUserUsualOrders(user);
    return NextResponse.json({ user: toPublicUser(user), usuals });
  } catch (err) {
    return jsonError(err);
  }
}
