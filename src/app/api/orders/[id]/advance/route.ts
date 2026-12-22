import { NextResponse } from 'next/server';
import { requireAuth } from '@/lib/auth';
import { advanceOrderForDemo } from '@/lib/commerce';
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
    const order = await advanceOrderForDemo(user, id);
    return NextResponse.json({ order });
  } catch (err) {
    return jsonError(err);
  }
}
