import { NextResponse } from 'next/server';
import { buildClearSessionCookie, extractTokenFromRequest, revokeSession } from '@/lib/auth';

export const runtime = 'nodejs';

export async function POST(req: Request) {
  const token = extractTokenFromRequest(req);
  if (token) {
    await revokeSession(token).catch(() => {});
  }
  const res = NextResponse.json({ ok: true });
  res.headers.set('Set-Cookie', buildClearSessionCookie());
  return res;
}
