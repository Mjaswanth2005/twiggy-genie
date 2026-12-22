import { NextResponse } from 'next/server';
import { extractTokenFromRequest, getUserByToken } from '@/lib/auth';
import { getMenu } from '@/lib/commerce';
import { jsonError } from '@/lib/http';
import { AuthUser, CITY_CENTERS, VegType } from '@/lib/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const url = new URL(req.url);
    const authed = await getUserByToken(extractTokenFromRequest(req));
    const user: AuthUser = authed ?? {
      id: 'anon',
      email: 'anon@twiggy.local',
      name: 'Guest',
      city: 'Bengaluru',
      address_line: CITY_CENTERS.Bengaluru.defaultAddress,
      lat: CITY_CENTERS.Bengaluru.lat,
      lng: CITY_CENTERS.Bengaluru.lng,
      diet: 'nonveg',
      allergens: [],
      default_budget: 500,
      is_eval: false,
      created_at: Date.now(),
    };

    const vegParam = url.searchParams.get('veg_type');
    const veg_type =
      vegParam === 'veg' || vegParam === 'egg' || vegParam === 'nonveg'
        ? (vegParam as VegType)
        : undefined;

    const result = await getMenu(user, {
      restaurant_id: id,
      query: url.searchParams.get('query') ?? undefined,
      veg_type,
      jain_only: url.searchParams.get('jain_only') === 'true',
      max_price: url.searchParams.get('max_price') ? Number(url.searchParams.get('max_price')) : undefined,
      min_spice: url.searchParams.get('min_spice') ? Number(url.searchParams.get('min_spice')) : undefined,
      max_spice: url.searchParams.get('max_spice') ? Number(url.searchParams.get('max_spice')) : undefined,
      safe_only: url.searchParams.get('safe_only') === 'true',
    });

    return NextResponse.json(result);
  } catch (err) {
    return jsonError(err);
  }
}
