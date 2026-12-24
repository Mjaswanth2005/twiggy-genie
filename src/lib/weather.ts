import { searchRestaurants } from './commerce';
import { AuthUser, CITY_CENTERS, SupportedCity } from './types';

export type WeatherKind = 'rainy' | 'hot' | 'cool' | 'pleasant';

export interface CityWeatherInfo {
  city: SupportedCity;
  kind: WeatherKind;
  label: string;
  temp_c: number;
  recommendation_theme: string;
  source: 'open-meteo' | 'override' | 'fallback';
}

export interface WeatherSuggestionItem {
  dish_id: string;
  dish_name: string;
  restaurant_id: string;
  restaurant_name: string;
  price: number;
  estimated_total: number;
  eta_minutes: number;
  spice_level: number;
  veg_type: string;
  reason: string;
}

const WEATHER_CACHE = new Map<string, { data: CityWeatherInfo; expiresAt: number }>();
const CACHE_TTL_MS = 15 * 60 * 1000;

export function parseWeatherOverride(raw?: string | null): WeatherKind | undefined {
  if (!raw) return undefined;
  const v = raw.trim().toLowerCase();
  if (v === 'rainy' || v === 'rain') return 'rainy';
  if (v === 'hot' || v === 'sunny' || v === 'warm') return 'hot';
  if (v === 'cool' || v === 'cold') return 'cool';
  if (v === 'pleasant' || v === 'clear' || v === 'mild') return 'pleasant';
  return undefined;
}

function describeKind(city: SupportedCity, kind: WeatherKind, temp_c: number, source: CityWeatherInfo['source']): CityWeatherInfo {
  switch (kind) {
    case 'rainy':
      return {
        city,
        kind,
        label: `Rainy · ${temp_c}°C`,
        temp_c,
        recommendation_theme: 'Hot snacks, spicy curries & warm comfort bowls',
        source,
      };
    case 'hot':
      return {
        city,
        kind,
        label: `Warm & Sunny · ${temp_c}°C`,
        temp_c,
        recommendation_theme: 'Light salads, cooling drinks & mild dishes',
        source,
      };
    case 'cool':
      return {
        city,
        kind,
        label: `Cool Breeze · ${temp_c}°C`,
        temp_c,
        recommendation_theme: 'Warming biryanis, rich curries & hot flatbreads',
        source,
      };
    default:
      return {
        city,
        kind: 'pleasant',
        label: `Pleasant · ${temp_c}°C`,
        temp_c,
        recommendation_theme: 'Fresh top-rated favorites near you',
        source,
      };
  }
}

export async function getCityWeather(
  city: SupportedCity,
  override?: WeatherKind
): Promise<CityWeatherInfo> {
  if (override) {
    const defaultTemps: Record<WeatherKind, number> = {
      rainy: 23,
      hot: 35,
      cool: 18,
      pleasant: 26,
    };
    return describeKind(city, override, defaultTemps[override], 'override');
  }

  const cached = WEATHER_CACHE.get(city);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.data;
  }

  const center = CITY_CENTERS[city];
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 2000);
  try {
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${center.lat}&longitude=${center.lng}&current=temperature_2m,weather_code`;
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = (await res.json()) as {
      current?: { temperature_2m?: number; weather_code?: number };
    };
    const temp = Math.round(Number(json.current?.temperature_2m ?? 26));
    const code = Number(json.current?.weather_code ?? 0);
    const kind: WeatherKind =
      code >= 51 ? 'rainy' : temp >= 31 ? 'hot' : temp <= 20 ? 'cool' : 'pleasant';
    const info = describeKind(city, kind, temp, 'open-meteo');
    WEATHER_CACHE.set(city, { data: info, expiresAt: Date.now() + CACHE_TTL_MS });
    return info;
  } catch {
    const fallback = describeKind(city, 'pleasant', 26, 'fallback');
    WEATHER_CACHE.set(city, { data: fallback, expiresAt: Date.now() + 60_000 });
    return fallback;
  } finally {
    clearTimeout(timer);
  }
}

export async function getWeatherSuggestions(
  user: AuthUser,
  override?: WeatherKind
): Promise<{ weather: CityWeatherInfo; suggestions: WeatherSuggestionItem[] }> {
  const weather = await getCityWeather(user.city, override);
  const restaurants = await searchRestaurants(user, {
    city: user.city,
    open_only: true,
    limit: 20,
  });

  const candidates: Array<{ score: number; item: WeatherSuggestionItem }> = [];
  const seenDishIds = new Set<string>();

  for (const r of restaurants) {
    for (const d of r.sample_dishes ?? []) {
      if (!d.is_safe_for_user || seenDishIds.has(d.id)) continue;
      seenDishIds.add(d.id);

      let score = d.rating * 10;
      let reason = `Popular in ${user.city}`;
      const lower = d.name.toLowerCase();

      if (weather.kind === 'rainy') {
        if (/\b(pakora|bhaji|samosa|puri|chilli|manchurian|khichdi|biryani|masala|curry|noodles|soup|tadka)\b/.test(lower)) {
          score += 30;
          reason = 'Hot rainy-day comfort pick';
        } else if (d.spice_level >= 3) {
          score += 20;
          reason = 'Warm & spicy for rainy weather';
        }
        if (/\b(ice|cold|lassi|custard|salad|juice)\b/.test(lower)) {
          score -= 35;
        }
      } else if (weather.kind === 'hot') {
        if (/\b(lassi|salad|custard|raita|curd|idli|upma|rasmalai|kheer)\b/.test(lower)) {
          score += 30;
          reason = 'Light & cooling for warm weather';
        } else if (d.spice_level <= 2) {
          score += 15;
          reason = 'Mild & easy in warm weather';
        }
      } else if (weather.kind === 'cool') {
        if (/\b(biryani|paneer|curry|dal|masala|butter|paratha|roti|dosa)\b/.test(lower)) {
          score += 25;
          reason = 'Warming meal for cool weather';
        }
      }

      candidates.push({
        score,
        item: {
          dish_id: d.id,
          dish_name: d.name,
          restaurant_id: r.id,
          restaurant_name: r.name,
          price: d.price,
          estimated_total: d.estimated_total,
          eta_minutes: d.eta_minutes,
          spice_level: d.spice_level,
          veg_type: d.veg_type,
          reason,
        },
      });
    }
  }

  candidates.sort((a, b) => b.score - a.score || a.item.price - b.item.price);
  return {
    weather,
    suggestions: candidates.slice(0, 3).map((c) => c.item),
  };
}
