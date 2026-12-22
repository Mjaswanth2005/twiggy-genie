import { NextResponse } from 'next/server';
import { extractTokenFromRequest, getUserByToken } from '@/lib/auth';
import { searchRestaurants } from '@/lib/commerce';
import { jsonError } from '@/lib/http';
import { AuthUser, CITY_CENTERS, normalizeCity } from '@/lib/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  try {
    const url = new URL(req.url);
    const token = extractTokenFromRequest(req);
    const authed = await getUserByToken(token);
    const cityParam = url.searchParams.get('city');
    const city = normalizeCity(cityParam ?? authed?.city ?? 'Bengaluru');
    const center = CITY_CENTERS[city];

    const user: AuthUser = authed ?? {
      id: 'anon',
      email: 'anon@twiggy.local',
      name: 'Guest',
      city,
      address_line: center.defaultAddress,
      lat: center.lat,
      lng: center.lng,
      diet: 'nonveg',
      allergens: [],
      default_budget: 500,
      is_eval: false,
      created_at: Date.now(),
    };

    const restaurants = await searchRestaurants(user, {
      query: url.searchParams.get('query') ?? undefined,
      city: cityParam ?? undefined,
      cuisine: url.searchParams.get('cuisine') ?? undefined,
      veg_only: url.searchParams.get('veg_only') === 'true',
      jain_only: url.searchParams.get('jain_only') === 'true',
      max_price: url.searchParams.get('max_price') ? Number(url.searchParams.get('max_price')) : undefined,
      min_spice: url.searchParams.get('min_spice') ? Number(url.searchParams.get('min_spice')) : undefined,
      max_spice: url.searchParams.get('max_spice') ? Number(url.searchParams.get('max_spice')) : undefined,
      min_rating: url.searchParams.get('min_rating') ? Number(url.searchParams.get('min_rating')) : undefined,
      max_eta_minutes: url.searchParams.get('max_eta_minutes')
        ? Number(url.searchParams.get('max_eta_minutes'))
        : undefined,
      exclude_allergens: url.searchParams.get('exclude_allergens')
        ? url.searchParams.get('exclude_allergens')!.split(',').map((s) => s.trim())
        : undefined,
      open_only: url.searchParams.get('open_only') === 'true',
      limit: url.searchParams.get('limit') ? Number(url.searchParams.get('limit')) : 20,
    });

    return NextResponse.json({ count: restaurants.length, restaurants });
  } catch (err) {
    return jsonError(err);
  }
}
