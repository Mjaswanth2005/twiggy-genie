import { NextResponse } from 'next/server';
import { requireAuth } from '@/lib/auth';
import { previewOrder } from '@/lib/commerce';
import { jsonError } from '@/lib/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  try {
    const user = await requireAuth(req);
    const preview = await previewOrder(user);
    return NextResponse.json(preview);
  } catch (err) {
    return jsonError(err);
  }
}
