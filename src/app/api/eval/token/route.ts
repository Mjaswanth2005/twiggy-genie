import { NextResponse } from 'next/server';
import { createEvalUserAndToken } from '@/lib/auth';
import { jsonError } from '@/lib/http';
import { toPublicUser } from '@/lib/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  try {
    let body: Record<string, unknown> = {};
    try {
      body = (await req.json()) as Record<string, unknown>;
    } catch {
      body = {};
    }

    const allergens = Array.isArray(body.allergens)
      ? body.allergens.filter((x): x is string => typeof x === 'string')
      : [];

    const { user, token } = await createEvalUserAndToken({
      diet: typeof body.diet === 'string' ? body.diet : undefined,
      allergens,
      city: typeof body.city === 'string' ? body.city : undefined,
      budget: body.budget !== undefined ? Number(body.budget) : undefined,
      name: typeof body.name === 'string' ? body.name : undefined,
      address_line: typeof body.address_line === 'string' ? body.address_line : undefined,
    });

    return NextResponse.json(
      {
        token,
        user: toPublicUser(user),
      },
      { status: 201 }
    );
  } catch (err) {
    return jsonError(err);
  }
}
