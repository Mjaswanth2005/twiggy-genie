import { NextResponse } from 'next/server';
import { requireAuth, updateUserProfile } from '@/lib/auth';
import { jsonError, readJsonBody } from '@/lib/http';
import { toPublicUser } from '@/lib/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  try {
    const user = await requireAuth(req);
    return NextResponse.json({ user: toPublicUser(user) });
  } catch (err) {
    return jsonError(err);
  }
}

export async function PATCH(req: Request) {
  try {
    const user = await requireAuth(req);
    const body = await readJsonBody(req);
    const updated = await updateUserProfile(user.id, {
      name: typeof body.name === 'string' ? body.name : undefined,
      city: typeof body.city === 'string' ? body.city : undefined,
      address_line: typeof body.address_line === 'string' ? body.address_line : undefined,
      diet: typeof body.diet === 'string' ? body.diet : undefined,
      allergens: body.allergens,
      budget: body.budget !== undefined ? Number(body.budget) : undefined,
      default_budget: body.default_budget !== undefined ? Number(body.default_budget) : undefined,
      saved_addresses: Array.isArray(body.saved_addresses) ? body.saved_addresses : undefined,
    });
    return NextResponse.json({ user: toPublicUser(updated) });
  } catch (err) {
    return jsonError(err);
  }
}
