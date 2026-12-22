import { NextResponse } from 'next/server';
import { buildSessionCookie, loginUser } from '@/lib/auth';
import { jsonError, readJsonBody } from '@/lib/http';
import { toPublicUser } from '@/lib/types';

export const runtime = 'nodejs';

export async function POST(req: Request) {
  try {
    const body = await readJsonBody(req);
    const { user, token } = await loginUser(String(body.email ?? ''), String(body.password ?? ''));
    const res = NextResponse.json({ token, user: toPublicUser(user) });
    res.headers.set('Set-Cookie', buildSessionCookie(token));
    return res;
  } catch (err) {
    return jsonError(err);
  }
}
