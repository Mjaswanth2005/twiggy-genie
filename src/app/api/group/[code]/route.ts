import { NextResponse } from 'next/server';
import { getMenu } from '@/lib/commerce';
import { getGroupOrder } from '@/lib/group-orders';
import { jsonError } from '@/lib/http';
import { AuthUser, CITY_CENTERS } from '@/lib/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(
  _req: Request,
  context: { params: Promise<{ code: string }> }
) {
  try {
    const { code } = await context.params;
    const group = await getGroupOrder(code);
    const guestViewer: AuthUser = {
      id: 'group-guest',
      email: 'guest@twiggy.local',
      name: 'Guest',
      city: 'Bengaluru',
      address_line: CITY_CENTERS.Bengaluru.defaultAddress,
      lat: CITY_CENTERS.Bengaluru.lat,
      lng: CITY_CENTERS.Bengaluru.lng,
      diet: 'nonveg',
      allergens: [],
      default_budget: 500,
      is_eval: true,
      created_at: Date.now(),
    };
    const menu = await getMenu(guestViewer, { restaurant_id: group.restaurant_id });
    return NextResponse.json({ group, menu: menu.dishes });
  } catch (err) {
    return jsonError(err);
  }
}
