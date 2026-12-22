import { NextResponse } from 'next/server';
import { buildSessionCookie, signupUser } from '@/lib/auth';
import { jsonError, readJsonBody } from '@/lib/http';
import { toPublicUser } from '@/lib/types';

export const runtime = 'nodejs';

export async function POST(req: Request) {
  try {
    const body = await readJsonBody(req);
    const { user, token } = await signupUser({
      email: String(body.email ?? ''),
      password: String(body.password ?? ''),
      name: typeof body.name === 'string' ? body.name : undefined,
      city: typeof body.city === 'string' ? body.city : undefined,
      address_line: typeof body.address_line === 'string' ? body.address_line : undefined,
      diet: typeof body.diet === 'string' ? body.diet : undefined,
      allergens: Array.isArray(body.allergens)
        ? body.allergens.filter((x): x is string => typeof x === 'string')
        : undefined,
      budget: body.budget !== undefined ? Number(body.budget) : undefined,
    });

    const res = NextResponse.json({ token, user: toPublicUser(user) }, { status: 201 });
    res.headers.set('Set-Cookie', buildSessionCookie(token));
    return res;
  } catch (err) {
    return jsonError(err);
  }
}
