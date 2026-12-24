import { NextResponse } from 'next/server';
import { requireAuth } from '@/lib/auth';
import { jsonError } from '@/lib/http';
import { getWeatherSuggestions, parseWeatherOverride } from '@/lib/weather';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  try {
    const user = await requireAuth(req);
    const url = new URL(req.url);
    const override = parseWeatherOverride(url.searchParams.get('weather'));
    const data = await getWeatherSuggestions(user, override);
    return NextResponse.json(data);
  } catch (err) {
    return jsonError(err);
  }
}
