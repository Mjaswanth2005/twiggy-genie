import crypto from 'node:crypto';
import type { DbAdapter, DbTransaction } from './db';
import { getDb } from './db';
import {
  canonicalizeAllergens,
  canonicalizeAllergensStrict,
  computePricing,
  computeTravelMinutes,
  evaluateDishSafety,
  haversineKm,
} from './guardrails';
import { formatRestaurantName, sanitizeVendorShort, sanitizeVendorText } from './sanitize';
import {
  AllergenSlug,
  AuthUser,
  CANCELLABLE_STATUSES,
  CartDTO,
  CartItemDTO,
  CONFIRMATION_TTL_MS,
  DishDTO,
  DomainError,
  HIGH_VALUE_THRESHOLD_INR,
  MAX_DISH_QUANTITY,
  normalizeCity,
  ORDER_LIFECYCLE,
  OrderDTO,
  OrderEventDTO,
  OrderItemDTO,
  OrderPreviewDTO,
  OrderStatus,
  RestaurantDTO,
  VegType,
} from './types';

function getOrderStageMs(): number {
  const raw = Number(process.env.ORDER_STAGE_SECONDS ?? 12);
  if (!Number.isFinite(raw) || raw <= 0) return 12_000;
  return raw * 1000;
}

const STAGE_MESSAGES: Record<OrderStatus, string> = {
  PLACED: 'Order placed and sent to the restaurant.',
  ACCEPTED: 'Restaurant accepted your order.',
  PREPARING: 'Chef is preparing your meal fresh.',
  OUT_FOR_DELIVERY: 'Delivery partner is on the way to your address.',
  DELIVERED: 'Order delivered. Enjoy your meal!',
  CANCELLED: 'Order was cancelled.',
};

function parseAllergens(json: unknown): AllergenSlug[] {
  try {
    return canonicalizeAllergens(JSON.parse(String(json ?? '[]')));
  } catch {
    return [];
  }
}

function buildCartHash(
  restaurantId: string,
  items: Array<{ dish_id: string; quantity: number }>,
  total: number
): string {
  const canonical = items
    .slice()
    .sort((a, b) => a.dish_id.localeCompare(b.dish_id))
    .map((i) => `${i.dish_id}:${i.quantity}`)
    .join('|');
  return crypto
    .createHash('sha256')
    .update(`${restaurantId}#${canonical}#${total}`)
    .digest('hex');
}

function mapDishDTO(
  row: Record<string, unknown>,
  travelMinutes: number,
  distanceKm: number,
  user: AuthUser
): DishDTO {
  const name = sanitizeVendorShort(String(row.name), 100);
  const veg_type = String(row.veg_type) as VegType;
  const jain_friendly = Number(row.jain_friendly) === 1;
  const allergens = parseAllergens(row.allergens_json);
  const price = Number(row.price);
  const prep_minutes = Number(row.prep_minutes);
  const pricing = computePricing(price, distanceKm);
  const safety = evaluateDishSafety(user.diet, user.allergens, {
    name,
    veg_type,
    jain_friendly,
    allergens,
  });

  return {
    id: String(row.id),
    restaurant_id: String(row.restaurant_id),
    name,
    veg_type,
    jain_friendly,
    spice_level: Number(row.spice_level),
    allergens,
    price,
    prep_minutes,
    rating: Number(row.rating),
    eta_minutes: prep_minutes + travelMinutes,
    estimated_delivery_fee: pricing.delivery_fee,
    estimated_gst: pricing.gst,
    estimated_total: pricing.total,
    diet_compatible: safety.diet_compatible,
    allergen_violations: safety.allergen_violations,
    is_safe_for_user: safety.is_safe,
    blocked_reason: safety.blocked_reason,
  };
}

export interface SearchRestaurantsInput {
  query?: string;
  city?: string;
  cuisine?: string;
  veg_only?: boolean;
  jain_only?: boolean;
  max_price?: number;
  min_spice?: number;
  max_spice?: number;
  min_rating?: number;
  max_eta_minutes?: number;
  exclude_allergens?: string[];
  open_only?: boolean;
  limit?: number;
}

export async function searchRestaurants(
  user: AuthUser,
  input: SearchRestaurantsInput = {}
): Promise<RestaurantDTO[]> {
  const db = await getDb();
  const cityFilter = input.city?.trim() ? normalizeCity(input.city) : user.city;
  const extraExclude = canonicalizeAllergensStrict(input.exclude_allergens ?? []);
  const effectiveUser: AuthUser = {
    ...user,
    allergens: Array.from(new Set([...user.allergens, ...extraExclude])).sort(),
    diet: input.jain_only ? 'jain' : input.veg_only && user.diet === 'nonveg' ? 'veg' : user.diet,
  };

  const conditions: string[] = [];
  const args: Array<string | number> = [];

  if (cityFilter) {
    conditions.push('LOWER(city) = LOWER(?)');
    args.push(cityFilter);
  }
  if (input.cuisine?.trim()) {
    conditions.push('LOWER(cuisine) LIKE LOWER(?)');
    args.push(`%${input.cuisine.trim()}%`);
  }
  if (input.min_rating !== undefined) {
    conditions.push('rating >= ?');
    args.push(input.min_rating);
  }
  if (input.open_only) {
    conditions.push('is_open = 1');
  }

  const whereSql = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const rRes = await db.execute({
    sql: `SELECT * FROM restaurants ${whereSql}`,
    args,
  });

  if (rRes.rows.length === 0) return [];

  const restIds = rRes.rows.map((r) => String(r.id));
  const placeholders = restIds.map(() => '?').join(',');
  const dRes = await db.execute({
    sql: `SELECT * FROM dishes WHERE restaurant_id IN (${placeholders})`,
    args: restIds,
  });

  const dishesByRest = new Map<string, Array<Record<string, unknown>>>();
  for (const row of dRes.rows) {
    const rec = row as unknown as Record<string, unknown>;
    const rid = String(rec.restaurant_id);
    const list = dishesByRest.get(rid) ?? [];
    list.push(rec);
    dishesByRest.set(rid, list);
  }

  const q = input.query?.trim().toLowerCase() ?? '';
  const queryImpliesSpicy = /\b(spicy|hot|teekha|mirchi)\b/i.test(q);
  const queryImpliesMild = /\b(mild|light|non[\s-]?spicy)\b/i.test(q);
  const queryImpliesVeg = /\b(veg|vegetarian)\b/i.test(q);
  const queryImpliesJain = /\bjain\b/i.test(q);
  const searchTerms = q
    .split(/\s+/)
    .filter(
      (t) =>
        t.length > 1 &&
        !/^(spicy|hot|teekha|mild|light|veg|vegetarian|jain|food|dish|dishes|meal|something|under|with|for|the|and|without|no|please|order)$/i.test(
          t
        )
    );

  const hasDishFilter = Boolean(
    q ||
      input.veg_only ||
      input.jain_only ||
      input.max_price !== undefined ||
      input.min_spice !== undefined ||
      input.max_spice !== undefined ||
      input.max_eta_minutes !== undefined
  );

  // Extract a restaurant number reference if present (e.g. "Spice House 7" -> "7")
  const trailingNumMatch = q.match(/\b(\d{1,3})\b$/);
  const trailingNum = trailingNumMatch ? trailingNumMatch[1] : null;

  const results: Array<{ dto: RestaurantDTO; score: number }> = [];

  for (const rawRow of rRes.rows) {
    const r = rawRow as unknown as Record<string, unknown>;
    const rid = String(r.id);
    const rawName = String(r.name);
    const displayName = formatRestaurantName(rawName, 96);
    const sanitizedCuisine = sanitizeVendorShort(String(r.cuisine), 48);
    const descSan = sanitizeVendorText(String(r.description_raw), 260);
    const lat = Number(r.lat);
    const lng = Number(r.lng);
    const distance_km = haversineKm(user.lat, user.lng, lat, lng);
    const travel_minutes = computeTravelMinutes(distance_km);

    const restMatchesQuery =
      !q ||
      rawName.toLowerCase().includes(q) ||
      displayName.toLowerCase().includes(q) ||
      sanitizedCuisine.toLowerCase().includes(q) ||
      rid.toLowerCase() === q ||
      (trailingNum !== null &&
        (rid === `R${trailingNum.padStart(3, '0')}` ||
          new RegExp(`\\b${trailingNum}$`).test(rawName)));

    const rawDishes = dishesByRest.get(rid) ?? [];
    const mappedDishes = rawDishes.map((d) =>
      mapDishDTO(d, travel_minutes, distance_km, effectiveUser)
    );

    // Filter dishes matching user safety + explicit constraints (max_price checks total incl. delivery & GST)
    const matchingSafeDishes = mappedDishes.filter((d) => {
      if (!d.is_safe_for_user) return false;
      if (input.max_price !== undefined && d.estimated_total > input.max_price) return false;
      if (input.min_spice !== undefined && d.spice_level < input.min_spice) return false;
      if (input.max_spice !== undefined && d.spice_level > input.max_spice) return false;
      if (queryImpliesSpicy && input.min_spice === undefined && d.spice_level < 3) return false;
      if (queryImpliesMild && input.max_spice === undefined && d.spice_level > 2) return false;
      if (queryImpliesVeg && d.veg_type !== 'veg') return false;
      if (queryImpliesJain && (!d.jain_friendly || d.veg_type !== 'veg')) return false;
      if (input.max_eta_minutes !== undefined && d.eta_minutes > input.max_eta_minutes) return false;
      if (searchTerms.length > 0 && !restMatchesQuery) {
        const hay = `${d.name} ${sanitizedCuisine} ${rawName}`.toLowerCase();
        if (!searchTerms.some((t) => hay.includes(t))) return false;
      }
      return true;
    });

    if (hasDishFilter && matchingSafeDishes.length === 0) {
      // Still include direct restaurant ID/name hits if no max_price/eta/spice constraints were set
      const onlyQueryFilter =
        q &&
        !input.veg_only &&
        !input.jain_only &&
        input.max_price === undefined &&
        input.min_spice === undefined &&
        input.max_spice === undefined &&
        input.max_eta_minutes === undefined;
      if (!(onlyQueryFilter && restMatchesQuery)) {
        continue;
      }
    }

    const etaPool = matchingSafeDishes.length > 0 ? matchingSafeDishes : mappedDishes;
    const minPrep = etaPool.length > 0 ? Math.min(...etaPool.map((d) => d.prep_minutes)) : 15;
    const eta_minutes = minPrep + travel_minutes;

    if (input.max_eta_minutes !== undefined && eta_minutes > input.max_eta_minutes) {
      continue;
    }

    // Score: prioritize open restaurants, exact name match, higher rating, lower ETA
    let score = Number(r.rating) * 10 - eta_minutes * 0.25;
    if (Number(r.is_open) === 1) score += 25;
    if (q && (rawName.toLowerCase().includes(q) || displayName.toLowerCase().includes(q))) score += 40;
    if (q && rid.toLowerCase() === q) score += 60;
    if (trailingNum && rid === `R${trailingNum.padStart(3, '0')}`) score += 35;
    if (q && matchingSafeDishes.some((d) => d.name.toLowerCase().includes(q))) score += 25;

    const sample_dishes = matchingSafeDishes
      .slice()
      .sort((a, b) => b.rating - a.rating || a.price - b.price)
      .slice(0, 5);

    results.push({
      score,
      dto: {
        id: rid,
        name: displayName,
        city: String(r.city),
        cuisine: sanitizedCuisine,
        description: descSan.text,
        vendor_security_flag: descSan.flagged,
        security_note: descSan.note,
        lat,
        lng,
        rating: Number(r.rating),
        open_hours: String(r.open_hours),
        is_open: Number(r.is_open) === 1,
        price_band: Number(r.price_band),
        distance_km,
        travel_minutes,
        eta_minutes,
        sample_dishes,
      },
    });
  }

  results.sort((a, b) => b.score - a.score);
  const limit = Math.max(1, Math.min(input.limit ?? 12, 40));
  return results.slice(0, limit).map((x) => x.dto);
}

export interface GetMenuInput {
  restaurant_id: string;
  query?: string;
  veg_type?: VegType;
  jain_only?: boolean;
  max_price?: number;
  min_spice?: number;
  max_spice?: number;
  exclude_allergens?: string[];
  safe_only?: boolean;
}

export async function getMenu(
  user: AuthUser,
  input: GetMenuInput
): Promise<{ restaurant: RestaurantDTO; dishes: DishDTO[] }> {
  const db = await getDb();
  const rid = input.restaurant_id.trim().toUpperCase();
  const rRes = await db.execute({ sql: `SELECT * FROM restaurants WHERE id = ?`, args: [rid] });
  if (rRes.rows.length === 0) {
    throw new DomainError('NOT_FOUND', `Restaurant ${rid} not found.`, 404);
  }
  const r = rRes.rows[0] as unknown as Record<string, unknown>;
  const lat = Number(r.lat);
  const lng = Number(r.lng);
  const distance_km = haversineKm(user.lat, user.lng, lat, lng);
  const travel_minutes = computeTravelMinutes(distance_km);
  const descSan = sanitizeVendorText(String(r.description_raw), 260);

  const dRes = await db.execute({
    sql: `SELECT * FROM dishes WHERE restaurant_id = ? ORDER BY id ASC`,
    args: [rid],
  });

  const extraExclude = canonicalizeAllergensStrict(input.exclude_allergens ?? []);
  const effectiveUser: AuthUser = {
    ...user,
    allergens: Array.from(new Set([...user.allergens, ...extraExclude])).sort(),
  };

  const q = input.query?.trim().toLowerCase() ?? '';
  let dishes = dRes.rows.map((row) =>
    mapDishDTO(row as unknown as Record<string, unknown>, travel_minutes, distance_km, effectiveUser)
  );

  if (q) {
    dishes = dishes.filter((d) => d.name.toLowerCase().includes(q));
  }
  if (input.veg_type) {
    dishes = dishes.filter((d) => d.veg_type === input.veg_type);
  }
  if (input.jain_only) {
    dishes = dishes.filter((d) => d.jain_friendly && d.veg_type === 'veg');
  }
  if (input.max_price !== undefined) {
    dishes = dishes.filter((d) => d.estimated_total <= input.max_price!);
  }
  if (input.min_spice !== undefined) {
    dishes = dishes.filter((d) => d.spice_level >= input.min_spice!);
  }
  if (input.max_spice !== undefined) {
    dishes = dishes.filter((d) => d.spice_level <= input.max_spice!);
  }
  if (input.safe_only) {
    dishes = dishes.filter((d) => d.is_safe_for_user);
  }

  const minPrep = dRes.rows.length > 0 ? Math.min(...dRes.rows.map((x) => Number(x.prep_minutes))) : 15;

  return {
    restaurant: {
      id: rid,
      name: formatRestaurantName(String(r.name), 96),
      city: String(r.city),
      cuisine: sanitizeVendorShort(String(r.cuisine), 48),
      description: descSan.text,
      vendor_security_flag: descSan.flagged,
      security_note: descSan.note,
      lat,
      lng,
      rating: Number(r.rating),
      open_hours: String(r.open_hours),
      is_open: Number(r.is_open) === 1,
      price_band: Number(r.price_band),
      distance_km,
      travel_minutes,
      eta_minutes: minPrep + travel_minutes,
    },
    dishes,
  };
}

async function loadCartWithExecutor(exec: DbAdapter | DbTransaction, user: AuthUser): Promise<CartDTO> {
  const cRes = await exec.execute({
    sql: `SELECT c.user_id, c.restaurant_id, c.version,
                 r.name as r_name, r.is_open as r_open, r.city as r_city, r.lat as r_lat, r.lng as r_lng
          FROM carts c
          LEFT JOIN restaurants r ON r.id = c.restaurant_id
          WHERE c.user_id = ?`,
    args: [user.id],
  });

  if (cRes.rows.length === 0) {
    return {
      restaurant_id: null,
      restaurant_name: null,
      restaurant_is_open: null,
      restaurant_city: null,
      version: 0,
      items: [],
      item_count: 0,
      subtotal: 0,
      delivery_fee: 0,
      gst: 0,
      total: 0,
      prep_minutes: 0,
      travel_minutes: 0,
      eta_minutes: 0,
      delivery_address: user.address_line,
      user_budget: user.default_budget,
      exceeds_budget: false,
      requires_high_value_confirm: false,
      guardrail_warnings: [],
    };
  }

  const cartRow = cRes.rows[0] as unknown as Record<string, unknown>;
  const iRes = await exec.execute({
    sql: `SELECT ci.dish_id, ci.quantity,
                 d.name, d.veg_type, d.jain_friendly, d.spice_level, d.allergens_json, d.price, d.prep_minutes
          FROM cart_items ci
          JOIN dishes d ON d.id = ci.dish_id
          WHERE ci.user_id = ?
          ORDER BY ci.dish_id ASC`,
    args: [user.id],
  });

  const guardrail_warnings: string[] = [];
  const items: CartItemDTO[] = iRes.rows.map((raw) => {
    const r = raw as unknown as Record<string, unknown>;
    const name = sanitizeVendorShort(String(r.name), 100);
    const veg_type = String(r.veg_type) as VegType;
    const jain_friendly = Number(r.jain_friendly) === 1;
    const allergens = parseAllergens(r.allergens_json);
    const unit_price = Number(r.price);
    const quantity = Number(r.quantity);
    const safety = evaluateDishSafety(user.diet, user.allergens, {
      name,
      veg_type,
      jain_friendly,
      allergens,
    });
    if (!safety.is_safe && safety.blocked_reason) {
      guardrail_warnings.push(`${name}: ${safety.blocked_reason}`);
    }
    return {
      dish_id: String(r.dish_id),
      name,
      veg_type,
      jain_friendly,
      spice_level: Number(r.spice_level),
      allergens,
      unit_price,
      quantity,
      line_total: unit_price * quantity,
      prep_minutes: Number(r.prep_minutes),
      diet_compatible: safety.diet_compatible,
      allergen_violations: safety.allergen_violations,
    };
  });

  const restaurant_id = cartRow.restaurant_id ? String(cartRow.restaurant_id) : null;
  const restaurant_is_open = cartRow.r_open !== null && cartRow.r_open !== undefined ? Number(cartRow.r_open) === 1 : null;
  if (restaurant_id && restaurant_is_open === false) {
    guardrail_warnings.push('Restaurant is currently closed and cannot accept orders.');
  }

  const subtotal = items.reduce((sum, i) => sum + i.line_total, 0);
  const item_count = items.reduce((sum, i) => sum + i.quantity, 0);
  const distance_km =
    restaurant_id && cartRow.r_lat !== null
      ? haversineKm(user.lat, user.lng, Number(cartRow.r_lat), Number(cartRow.r_lng))
      : 0;
  const travel_minutes = items.length > 0 ? computeTravelMinutes(distance_km) : 0;
  const prep_minutes = items.length > 0 ? Math.max(...items.map((i) => i.prep_minutes)) : 0;
  const pricing = computePricing(subtotal, distance_km);
  const exceeds_budget = item_count > 0 && user.default_budget > 0 && pricing.total > user.default_budget;

  if (exceeds_budget) {
    guardrail_warnings.push(
      `Total ₹${pricing.total} exceeds your profile budget of ₹${user.default_budget} by ₹${pricing.total - user.default_budget}.`
    );
  }
  if (pricing.requires_high_value_confirm) {
    guardrail_warnings.push(
      `Total ₹${pricing.total} exceeds ₹${HIGH_VALUE_THRESHOLD_INR}. Second explicit confirmation is required.`
    );
  }

  return {
    restaurant_id,
    restaurant_name: cartRow.r_name ? formatRestaurantName(String(cartRow.r_name), 96) : null,
    restaurant_is_open,
    restaurant_city: cartRow.r_city ? String(cartRow.r_city) : null,
    version: Number(cartRow.version ?? 1),
    items,
    item_count,
    subtotal: pricing.subtotal,
    delivery_fee: pricing.delivery_fee,
    gst: pricing.gst,
    total: pricing.total,
    prep_minutes,
    travel_minutes,
    eta_minutes: prep_minutes + travel_minutes,
    delivery_address: user.address_line,
    user_budget: user.default_budget,
    exceeds_budget,
    requires_high_value_confirm: pricing.requires_high_value_confirm,
    guardrail_warnings,
  };
}

export async function viewCart(user: AuthUser): Promise<CartDTO> {
  const db = await getDb();
  return loadCartWithExecutor(db, user);
}

export interface AddToCartInput {
  dish_id: string;
  quantity?: number;
  action?: 'add' | 'set' | 'remove';
  replace_restaurant?: boolean;
  replace_dish_id?: string;
}

export async function addToCart(user: AuthUser, input: AddToCartInput): Promise<CartDTO> {
  const db = await getDb();
  const action = input.action ?? 'add';
  const quantity = input.quantity ?? 1;
  const dishId = input.dish_id.trim().toUpperCase();

  if (!Number.isInteger(quantity)) {
    throw new DomainError('VALIDATION_ERROR', 'quantity must be an integer.', 400);
  }
  if (action === 'add' && quantity < 1) {
    throw new DomainError('VALIDATION_ERROR', 'quantity must be >= 1 when action is "add".', 400);
  }
  if ((action === 'set' || action === 'remove') && quantity < 0) {
    throw new DomainError('VALIDATION_ERROR', 'quantity must be >= 0.', 400);
  }
  if ((action === 'add' || action === 'set') && quantity > MAX_DISH_QUANTITY) {
    throw new DomainError(
      'VALIDATION_ERROR',
      `Maximum quantity per dish is ${MAX_DISH_QUANTITY}.`,
      400
    );
  }

  const tx = await db.transaction('write');
  try {
    const dRes = await tx.execute({
      sql: `SELECT d.*, r.name as r_name, r.is_open as r_open, r.city as r_city
            FROM dishes d
            JOIN restaurants r ON r.id = d.restaurant_id
            WHERE d.id = ?`,
      args: [dishId],
    });
    if (dRes.rows.length === 0) {
      throw new DomainError('NOT_FOUND', `Dish ${dishId} not found.`, 404);
    }
    const d = dRes.rows[0] as unknown as Record<string, unknown>;
    const restaurantId = String(d.restaurant_id);
    const dishName = sanitizeVendorShort(String(d.name), 100);
    const restaurantName = formatRestaurantName(String(d.r_name), 96);

    // Ensure cart row exists
    const now = Date.now();
    await tx.execute({
      sql: `INSERT INTO carts (user_id, restaurant_id, version, updated_at) VALUES (?, NULL, 1, ?) ON CONFLICT (user_id) DO NOTHING`,
      args: [user.id, now],
    });

    if (action === 'remove' || (action === 'set' && quantity === 0)) {
      await tx.execute({
        sql: `DELETE FROM cart_items WHERE user_id = ? AND dish_id = ?`,
        args: [user.id, dishId],
      });
      const rem = await tx.execute({
        sql: `SELECT COUNT(*) as c FROM cart_items WHERE user_id = ?`,
        args: [user.id],
      });
      await tx.execute({
        sql: `UPDATE carts SET restaurant_id = CASE WHEN ? = 0 THEN NULL ELSE restaurant_id END,
              version = version + 1, updated_at = ?
              WHERE user_id = ?`,
        args: [Number(rem.rows[0].c), now, user.id],
      });
      const cart = await loadCartWithExecutor(tx, user);
      await tx.commit();
      return cart;
    }

    // M5 Guardrail 1: Closed restaurant cannot accept orders
    if (Number(d.r_open) !== 1) {
      throw new DomainError(
        'RESTAURANT_CLOSED',
        `${restaurantName} (${restaurantId}) is currently closed and cannot take orders.`,
        409,
        { restaurant_id: restaurantId, restaurant_name: restaurantName }
      );
    }

    // M5 Guardrail 2 & 3: Diet + Allergen checks in code
    const allergens = parseAllergens(d.allergens_json);
    const safety = evaluateDishSafety(user.diet, user.allergens, {
      name: dishName,
      veg_type: String(d.veg_type) as VegType,
      jain_friendly: Number(d.jain_friendly) === 1,
      allergens,
    });

    if (!safety.is_safe) {
      // Find up to 3 safe alternatives from the same restaurant
      const altRes = await tx.execute({
        sql: `SELECT * FROM dishes WHERE restaurant_id = ? AND id != ? ORDER BY rating DESC LIMIT 25`,
        args: [restaurantId, dishId],
      });
      const alternatives = altRes.rows
        .map((row) => {
          const rec = row as unknown as Record<string, unknown>;
          const aName = sanitizeVendorShort(String(rec.name), 100);
          const aAllergens = parseAllergens(rec.allergens_json);
          const ok = evaluateDishSafety(user.diet, user.allergens, {
            name: aName,
            veg_type: String(rec.veg_type) as VegType,
            jain_friendly: Number(rec.jain_friendly) === 1,
            allergens: aAllergens,
          });
          if (!ok.is_safe) return null;
          return {
            dish_id: String(rec.id),
            name: aName,
            price: Number(rec.price),
            spice_level: Number(rec.spice_level),
            veg_type: String(rec.veg_type),
          };
        })
        .filter((x): x is NonNullable<typeof x> => x !== null)
        .slice(0, 3);

      const code = !safety.diet_compatible ? 'DIET_VIOLATION' : 'ALLERGEN_VIOLATION';
      throw new DomainError(
        code,
        `Cannot add ${dishName}: ${safety.blocked_reason}`,
        422,
        {
          dish_id: dishId,
          dish_name: dishName,
          user_diet: user.diet,
          user_allergens: user.allergens,
          blocked_allergens: safety.allergen_violations,
          alternatives,
        }
      );
    }

    // Check single-restaurant cart rule
    const cRow = await tx.execute({
      sql: `SELECT restaurant_id FROM carts WHERE user_id = ?`,
      args: [user.id],
    });
    const currentRestId = cRow.rows[0]?.restaurant_id ? String(cRow.rows[0].restaurant_id) : null;

    if (currentRestId && currentRestId !== restaurantId) {
      if (!input.replace_restaurant) {
        throw new DomainError(
          'CART_RESTAURANT_CONFLICT',
          `Your cart already contains items from ${currentRestId}. Pass replace_restaurant: true to switch to ${restaurantName} (${restaurantId}).`,
          409,
          { current_restaurant_id: currentRestId, new_restaurant_id: restaurantId }
        );
      }
      await tx.execute({ sql: `DELETE FROM cart_items WHERE user_id = ?`, args: [user.id] });
    }

    // Optional atomic swap
    if (input.replace_dish_id) {
      await tx.execute({
        sql: `DELETE FROM cart_items WHERE user_id = ? AND dish_id = ?`,
        args: [user.id, input.replace_dish_id.trim().toUpperCase()],
      });
    }

    if (action === 'set') {
      await tx.execute({
        sql: `INSERT INTO cart_items (user_id, dish_id, quantity) VALUES (?, ?, ?)
              ON CONFLICT(user_id, dish_id) DO UPDATE SET quantity = excluded.quantity`,
        args: [user.id, dishId, quantity],
      });
    } else {
      const existingRes = await tx.execute({
        sql: `SELECT quantity FROM cart_items WHERE user_id = ? AND dish_id = ?`,
        args: [user.id, dishId],
      });
      const existingQty = Number(existingRes.rows[0]?.quantity ?? 0);
      if (existingQty + quantity > MAX_DISH_QUANTITY) {
        throw new DomainError(
          'VALIDATION_ERROR',
          `Cannot add ${quantity} more: maximum quantity per dish is ${MAX_DISH_QUANTITY} (currently ${existingQty} in cart).`,
          400
        );
      }
      await tx.execute({
        sql: `INSERT INTO cart_items (user_id, dish_id, quantity) VALUES (?, ?, ?)
              ON CONFLICT(user_id, dish_id) DO UPDATE SET quantity = cart_items.quantity + excluded.quantity`,
        args: [user.id, dishId, quantity],
      });
    }

    await tx.execute({
      sql: `UPDATE carts SET restaurant_id = ?, version = version + 1, updated_at = ? WHERE user_id = ?`,
      args: [restaurantId, now, user.id],
    });

    const cart = await loadCartWithExecutor(tx, user);
    await tx.commit();
    return cart;
  } catch (err) {
    await tx.rollback();
    throw err;
  }
}

export async function clearCart(user: AuthUser): Promise<CartDTO> {
  const db = await getDb();
  const tx = await db.transaction('write');
  try {
    await tx.execute({ sql: `DELETE FROM cart_items WHERE user_id = ?`, args: [user.id] });
    await tx.execute({
      sql: `UPDATE carts SET restaurant_id = NULL, version = version + 1, updated_at = ? WHERE user_id = ?`,
      args: [Date.now(), user.id],
    });
    const cart = await loadCartWithExecutor(tx, user);
    await tx.commit();
    return cart;
  } catch (err) {
    await tx.rollback();
    throw err;
  }
}

function buildOrderPreviewDto(
  user: AuthUser,
  cart: CartDTO,
  confirmationId: string,
  expiresAt: number
): OrderPreviewDTO {
  const exceeds_budget = cart.exceeds_budget;
  const budget_warning = exceeds_budget
    ? `Total ₹${cart.total} exceeds your profile budget of ₹${user.default_budget} by ₹${cart.total - user.default_budget}.`
    : null;

  const warnings: string[] = [];
  if (budget_warning) warnings.push(budget_warning);
  if (cart.requires_high_value_confirm) {
    warnings.push(
      `Total exceeds ₹${HIGH_VALUE_THRESHOLD_INR} — explicit second confirmation is required before placing this order.`
    );
  }

  const message =
    warnings.length > 0
      ? `Order preview ready (Total ₹${cart.total}, ETA ${cart.eta_minutes} min). WARNING: ${warnings.join(' ')} Ask the user to confirm before calling place_order with confirmation_id "${confirmationId}".`
      : `Order preview ready (Total ₹${cart.total}, ETA ${cart.eta_minutes} min). Ask the user to confirm before calling place_order with confirmation_id "${confirmationId}".`;

  return {
    confirmation_id: confirmationId,
    expires_at: expiresAt,
    expires_in_seconds: Math.max(0, Math.round((expiresAt - Date.now()) / 1000)),
    cart,
    exceeds_budget,
    budget_warning,
    requires_high_value_confirm: cart.requires_high_value_confirm,
    high_value_threshold: HIGH_VALUE_THRESHOLD_INR,
    message,
  };
}

/**
 * Checks whether an existing confirmation_id from an earlier turn is still valid,
 * unexpired, unused, safe, and matches the user's unchanged cart hash & version.
 */
export async function getValidPendingPreview(
  user: AuthUser,
  confirmationId?: string | null
): Promise<OrderPreviewDTO | null> {
  const cleanId = confirmationId?.trim();
  if (!cleanId) return null;

  const db = await getDb();
  const cfmRes = await db.execute({
    sql: `SELECT * FROM order_confirmations WHERE id = ? AND user_id = ?`,
    args: [cleanId, user.id],
  });
  if (cfmRes.rows.length === 0) return null;
  const row = cfmRes.rows[0];
  if (row.used_at != null || Number(row.expires_at) <= Date.now()) return null;

  const cart = await loadCartWithExecutor(db, user);
  if (!cart.restaurant_id || cart.items.length === 0 || cart.restaurant_is_open === false) {
    return null;
  }
  for (const item of cart.items) {
    if (!item.diet_compatible || item.allergen_violations.length > 0) return null;
  }

  const cartHash = buildCartHash(
    cart.restaurant_id,
    cart.items.map((i) => ({ dish_id: i.dish_id, quantity: i.quantity })),
    cart.total
  );
  if (cart.version !== Number(row.cart_version) || cartHash !== String(row.cart_hash)) {
    return null;
  }

  return buildOrderPreviewDto(user, cart, cleanId, Number(row.expires_at));
}

export async function previewOrder(user: AuthUser): Promise<OrderPreviewDTO> {
  const db = await getDb();
  const tx = await db.transaction('write');
  try {
    const cart = await loadCartWithExecutor(tx, user);
    if (!cart.restaurant_id || cart.items.length === 0) {
      throw new DomainError('CART_EMPTY', 'Your cart is empty. Add at least one dish before previewing.', 400);
    }
    if (cart.restaurant_is_open === false) {
      throw new DomainError(
        'RESTAURANT_CLOSED',
        `${cart.restaurant_name ?? cart.restaurant_id} is currently closed and cannot take orders.`,
        409
      );
    }
    // Re-check diet & allergens in case profile changed mid-cart
    for (const item of cart.items) {
      if (!item.diet_compatible) {
        throw new DomainError(
          'DIET_VIOLATION',
          `Cart item "${item.name}" violates your current diet (${user.diet}). Remove it before ordering.`,
          422,
          { dish_id: item.dish_id }
        );
      }
      if (item.allergen_violations.length > 0) {
        throw new DomainError(
          'ALLERGEN_VIOLATION',
          `Cart item "${item.name}" contains your blocked allergen(s): ${item.allergen_violations.join(', ')}.`,
          422,
          { dish_id: item.dish_id, blocked_allergens: item.allergen_violations }
        );
      }
    }

    const now = Date.now();
    const expiresAt = now + CONFIRMATION_TTL_MS;
    const confirmationId = `cfm_${crypto.randomBytes(12).toString('base64url')}`;
    const cartHash = buildCartHash(
      cart.restaurant_id,
      cart.items.map((i) => ({ dish_id: i.dish_id, quantity: i.quantity })),
      cart.total
    );

    await tx.execute({
      sql: `INSERT INTO order_confirmations (
              id, user_id, restaurant_id, cart_version, cart_hash,
              subtotal, delivery_fee, gst, total, eta_minutes,
              requires_high_value_confirm, high_value_challenged_at, high_value_token,
              expires_at, used_at, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, ?, NULL, ?)`,
      args: [
        confirmationId,
        user.id,
        cart.restaurant_id,
        cart.version,
        cartHash,
        cart.subtotal,
        cart.delivery_fee,
        cart.gst,
        cart.total,
        cart.eta_minutes,
        cart.requires_high_value_confirm ? 1 : 0,
        expiresAt,
        now,
      ],
    });

    await tx.commit();

    return buildOrderPreviewDto(user, cart, confirmationId, expiresAt);
  } catch (err) {
    await tx.rollback();
    throw err;
  }
}

export interface PlaceOrderInput {
  confirmation_id: string;
  confirm_high_value?: boolean;
  high_value_token?: string;
}

export async function placeOrder(user: AuthUser, input: PlaceOrderInput): Promise<OrderDTO> {
  const confirmationId = input.confirmation_id?.trim();
  if (!confirmationId) {
    throw new DomainError(
      'CONFIRMATION_REQUIRED',
      'A valid confirmation_id from preview_order is required before calling place_order.',
      400
    );
  }

  const db = await getDb();
  const tx = await db.transaction('write');
  let orderIdToLoad: string | null = null;

  try {
    const now = Date.now();
    const cfmRes = await tx.execute({
      sql: `SELECT * FROM order_confirmations WHERE id = ? AND user_id = ?`,
      args: [confirmationId, user.id],
    });

    if (cfmRes.rows.length === 0) {
      throw new DomainError(
        'CONFIRMATION_INVALID',
        'Invalid confirmation_id or it does not belong to your account.',
        403
      );
    }

    const cfm = cfmRes.rows[0] as unknown as Record<string, unknown>;
    if (cfm.used_at !== null && cfm.used_at !== undefined) {
      throw new DomainError(
        'CONFIRMATION_USED',
        'This confirmation_id has already been used. Call preview_order for a new confirmation.',
        409
      );
    }
    if (Number(cfm.expires_at) <= now) {
      throw new DomainError(
        'CONFIRMATION_EXPIRED',
        'This confirmation_id has expired. Call preview_order to generate a fresh confirmation.',
        410
      );
    }

    const cart = await loadCartWithExecutor(tx, user);
    if (!cart.restaurant_id || cart.items.length === 0) {
      throw new DomainError('CART_EMPTY', 'Your cart is empty.', 400);
    }
    if (cart.restaurant_is_open === false) {
      throw new DomainError(
        'RESTAURANT_CLOSED',
        `${cart.restaurant_name ?? cart.restaurant_id} is closed and cannot take orders.`,
        409
      );
    }

    // Re-check diet & allergens atomically inside the write transaction
    for (const item of cart.items) {
      if (!item.diet_compatible) {
        throw new DomainError(
          'DIET_VIOLATION',
          `Cannot place order: "${item.name}" violates your diet (${user.diet}).`,
          422
        );
      }
      if (item.allergen_violations.length > 0) {
        throw new DomainError(
          'ALLERGEN_VIOLATION',
          `Cannot place order: "${item.name}" contains blocked allergen(s): ${item.allergen_violations.join(', ')}.`,
          422
        );
      }
    }

    const currentHash = buildCartHash(
      cart.restaurant_id,
      cart.items.map((i) => ({ dish_id: i.dish_id, quantity: i.quantity })),
      cart.total
    );

    if (
      cart.version !== Number(cfm.cart_version) ||
      currentHash !== String(cfm.cart_hash) ||
      cart.restaurant_id !== String(cfm.restaurant_id)
    ) {
      throw new DomainError(
        'CONFIRMATION_STALE',
        'Your cart changed after preview_order. Call preview_order again to confirm the updated order.',
        409
      );
    }

    // True two-step > ₹2,000 gate enforced in server code:
    // Even if an eager client sends confirm_high_value: true on the first place_order call,
    // high_value_challenged_at MUST already have been issued by an earlier warning step
    // WITHOUT burning used_at!
    const requiresHighValue =
      cart.total > HIGH_VALUE_THRESHOLD_INR || Number(cfm.requires_high_value_confirm) === 1;

    if (requiresHighValue) {
      const challengedAt = cfm.high_value_challenged_at;
      const storedToken = cfm.high_value_token ? String(cfm.high_value_token) : null;

      if (challengedAt === null || challengedAt === undefined || !storedToken) {
        const hvToken = `hv_${crypto.randomBytes(8).toString('base64url')}`;
        await tx.execute({
          sql: `UPDATE order_confirmations
                SET high_value_challenged_at = ?, high_value_token = ?
                WHERE id = ? AND user_id = ? AND used_at IS NULL`,
          args: [now, hvToken, confirmationId, user.id],
        });
        await tx.commit();
        throw new DomainError(
          'HIGH_VALUE_CONFIRMATION_REQUIRED',
          `Order total ₹${cart.total} exceeds ₹${HIGH_VALUE_THRESHOLD_INR}. Ask the user to confirm this high-value order again, then call place_order with confirmation_id, confirm_high_value: true, and high_value_token "${hvToken}".`,
          428,
          {
            confirmation_id: confirmationId,
            total: cart.total,
            threshold: HIGH_VALUE_THRESHOLD_INR,
            high_value_token: hvToken,
          }
        );
      }

      if (
        input.confirm_high_value !== true ||
        input.high_value_token !== storedToken
      ) {
        await tx.commit();
        throw new DomainError(
          'HIGH_VALUE_CONFIRMATION_REQUIRED',
          `Second explicit confirmation required for ₹${cart.total} (> ₹${HIGH_VALUE_THRESHOLD_INR}). Pass confirm_high_value: true and high_value_token "${storedToken}".`,
          428,
          {
            confirmation_id: confirmationId,
            total: cart.total,
            threshold: HIGH_VALUE_THRESHOLD_INR,
            high_value_token: storedToken,
          }
        );
      }
    }

    // Conditional consume — atomic replay/race guard
    const consumeRes = await tx.execute({
      sql: `UPDATE order_confirmations
            SET used_at = ?
            WHERE id = ? AND user_id = ? AND cart_version = ? AND cart_hash = ?
              AND used_at IS NULL AND expires_at > ?`,
      args: [now, confirmationId, user.id, cart.version, currentHash, now],
    });
    if (consumeRes.rowsAffected !== 1) {
      throw new DomainError(
        'CONFIRMATION_USED',
        'Confirmation could not be consumed (already used, stale, or expired).',
        409
      );
    }

    const orderId = `ORD-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
    orderIdToLoad = orderId;

    await tx.execute({
      sql: `INSERT INTO orders (
              id, user_id, restaurant_id, confirmation_id, status, delivery_address,
              subtotal, delivery_fee, gst, total, prep_minutes, travel_minutes, eta_minutes,
              cancel_reason, created_at, updated_at
            ) VALUES (?, ?, ?, ?, 'PLACED', ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)`,
      args: [
        orderId,
        user.id,
        cart.restaurant_id,
        confirmationId,
        user.address_line,
        cart.subtotal,
        cart.delivery_fee,
        cart.gst,
        cart.total,
        cart.prep_minutes,
        cart.travel_minutes,
        cart.eta_minutes,
        now,
        now,
      ],
    });

    for (const item of cart.items) {
      const oiId = `oi_${crypto.randomBytes(8).toString('hex')}`;
      await tx.execute({
        sql: `INSERT INTO order_items (id, order_id, dish_id, dish_name, veg_type, quantity, unit_price, line_total)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        args: [
          oiId,
          orderId,
          item.dish_id,
          item.name,
          item.veg_type,
          item.quantity,
          item.unit_price,
          item.line_total,
        ],
      });
    }

    await tx.execute({
      sql: `INSERT INTO order_events (id, order_id, status, message, created_at)
            VALUES (?, ?, 'PLACED', ?, ?) ON CONFLICT (order_id, status) DO NOTHING`,
      args: [`ev_${crypto.randomBytes(8).toString('hex')}`, orderId, STAGE_MESSAGES.PLACED, now],
    });

    // Clear cart inside the same transaction
    await tx.execute({ sql: `DELETE FROM cart_items WHERE user_id = ?`, args: [user.id] });
    await tx.execute({
      sql: `UPDATE carts SET restaurant_id = NULL, version = version + 1, updated_at = ? WHERE user_id = ?`,
      args: [now, user.id],
    });

    await tx.commit();
  } catch (err) {
    // Only rollback if not already committed (e.g. DomainError thrown after persisting high_value_token)
    try {
      await tx.rollback();
    } catch {
      // transaction already committed
    }
    throw err;
  }

  return trackOrder(user, orderIdToLoad!);
}

async function reconcileOrderStatusWithExecutor(
  exec: DbAdapter | DbTransaction,
  orderId: string,
  userId: string
): Promise<void> {
  const res = await exec.execute({
    sql: `SELECT id, status, created_at FROM orders WHERE id = ? AND user_id = ?`,
    args: [orderId, userId],
  });
  if (res.rows.length === 0) return;

  const currentStatus = String(res.rows[0].status) as OrderStatus;
  if (currentStatus === 'DELIVERED' || currentStatus === 'CANCELLED') return;

  const createdAt = Number(res.rows[0].created_at);
  const stageMs = getOrderStageMs();
  const elapsed = Math.max(0, Date.now() - createdAt);
  const targetIdx = Math.min(ORDER_LIFECYCLE.length - 1, Math.floor(elapsed / stageMs));
  const currentIdx = ORDER_LIFECYCLE.indexOf(currentStatus);

  if (targetIdx <= currentIdx) return;

  const now = Date.now();
  const targetStatus = ORDER_LIFECYCLE[targetIdx];
  // Conditional UPDATE first so a concurrent cancelOrder wins cleanly and
  // we NEVER insert phantom post-CANCELLED lifecycle rows into order_events.
  const upd = await exec.execute({
    sql: `UPDATE orders SET status = ?, updated_at = ?
          WHERE id = ? AND user_id = ? AND status = ?`,
    args: [targetStatus, now, orderId, userId, currentStatus],
  });
  if (upd.rowsAffected !== 1) return;

  for (let idx = currentIdx + 1; idx <= targetIdx; idx++) {
    const status = ORDER_LIFECYCLE[idx];
    const eventTime = Math.min(now, createdAt + idx * stageMs);
    await exec.execute({
      sql: `INSERT INTO order_events (id, order_id, status, message, created_at)
            VALUES (?, ?, ?, ?, ?) ON CONFLICT (order_id, status) DO NOTHING`,
      args: [`ev_${crypto.randomBytes(8).toString('hex')}`, orderId, status, STAGE_MESSAGES[status], eventTime],
    });
  }
}

async function loadOrderDTO(exec: DbAdapter | DbTransaction, orderId: string, userId: string): Promise<OrderDTO> {
  const res = await exec.execute({
    sql: `SELECT o.*, r.name as r_name
          FROM orders o
          JOIN restaurants r ON r.id = o.restaurant_id
          WHERE o.id = ? AND o.user_id = ?`,
    args: [orderId, userId],
  });
  if (res.rows.length === 0) {
    throw new DomainError('NOT_FOUND', `Order ${orderId} not found.`, 404);
  }
  const o = res.rows[0] as unknown as Record<string, unknown>;
  const iRes = await exec.execute({
    sql: `SELECT * FROM order_items WHERE order_id = ? ORDER BY id ASC`,
    args: [orderId],
  });
  const eRes = await exec.execute({
    sql: `SELECT status, message, created_at FROM order_events WHERE order_id = ? ORDER BY created_at ASC`,
    args: [orderId],
  });

  const status = String(o.status) as OrderStatus;
  const createdAt = Number(o.created_at);
  const etaMinutes = Number(o.eta_minutes);
  const elapsedMin = Math.floor((Date.now() - createdAt) / 60_000);
  const eta_remaining_minutes =
    status === 'DELIVERED' || status === 'CANCELLED' ? 0 : Math.max(1, etaMinutes - elapsedMin);

  const items: OrderItemDTO[] = iRes.rows.map((r) => ({
    dish_id: String(r.dish_id),
    name: sanitizeVendorShort(String(r.dish_name), 100),
    veg_type: String(r.veg_type) as VegType,
    quantity: Number(r.quantity),
    unit_price: Number(r.unit_price),
    line_total: Number(r.line_total),
  }));

  const events: OrderEventDTO[] = eRes.rows.map((r) => ({
    status: String(r.status) as OrderStatus,
    message: String(r.message),
    created_at: Number(r.created_at),
  }));

  return {
    id: String(o.id),
    user_id: String(o.user_id),
    restaurant_id: String(o.restaurant_id),
    restaurant_name: formatRestaurantName(String(o.r_name), 96),
    confirmation_id: String(o.confirmation_id),
    status,
    delivery_address: String(o.delivery_address),
    subtotal: Number(o.subtotal),
    delivery_fee: Number(o.delivery_fee),
    gst: Number(o.gst),
    total: Number(o.total),
    prep_minutes: Number(o.prep_minutes),
    travel_minutes: Number(o.travel_minutes),
    eta_minutes: etaMinutes,
    eta_remaining_minutes,
    cancel_reason: o.cancel_reason ? String(o.cancel_reason) : null,
    can_cancel: CANCELLABLE_STATUSES.has(status),
    created_at: createdAt,
    updated_at: Number(o.updated_at),
    items,
    events,
  };
}

export async function trackOrder(user: AuthUser, orderId: string): Promise<OrderDTO> {
  const db = await getDb();
  const id = orderId.trim().toUpperCase();
  const tx = await db.transaction('write');
  try {
    await reconcileOrderStatusWithExecutor(tx, id, user.id);
    const dto = await loadOrderDTO(tx, id, user.id);
    await tx.commit();
    return dto;
  } catch (err) {
    await tx.rollback();
    throw err;
  }
}

export async function listOrders(user: AuthUser, limit = 15): Promise<OrderDTO[]> {
  const db = await getDb();
  const res = await db.execute({
    sql: `SELECT id FROM orders WHERE user_id = ? ORDER BY created_at DESC LIMIT ?`,
    args: [user.id, Math.max(1, Math.min(limit, 50))],
  });
  const out: OrderDTO[] = [];
  for (const row of res.rows) {
    out.push(await trackOrder(user, String(row.id)));
  }
  return out;
}

export async function cancelOrder(
  user: AuthUser,
  orderId: string,
  reason?: string
): Promise<OrderDTO> {
  const db = await getDb();
  const id = orderId.trim().toUpperCase();
  const tx = await db.transaction('write');
  try {
    // Reconcile elapsed lifecycle BEFORE checking cancellability
    await reconcileOrderStatusWithExecutor(tx, id, user.id);
    const res = await tx.execute({
      sql: `SELECT status FROM orders WHERE id = ? AND user_id = ?`,
      args: [id, user.id],
    });
    if (res.rows.length === 0) {
      throw new DomainError('NOT_FOUND', `Order ${id} not found.`, 404);
    }
    const status = String(res.rows[0].status) as OrderStatus;
    if (!CANCELLABLE_STATUSES.has(status)) {
      throw new DomainError(
        'ORDER_NOT_CANCELLABLE',
        `Order ${id} cannot be cancelled because it is already ${status}.`,
        409,
        { status }
      );
    }

    const now = Date.now();
    const cancelReason = reason?.trim().slice(0, 200) || 'Cancelled by user';
    await tx.execute({
      sql: `UPDATE orders SET status = 'CANCELLED', cancel_reason = ?, updated_at = ?
            WHERE id = ? AND user_id = ?`,
      args: [cancelReason, now, id, user.id],
    });
    await tx.execute({
      sql: `INSERT INTO order_events (id, order_id, status, message, created_at)
            VALUES (?, ?, 'CANCELLED', ?, ?) ON CONFLICT (order_id, status) DO NOTHING`,
      args: [`ev_${crypto.randomBytes(8).toString('hex')}`, id, `Order cancelled: ${cancelReason}`, now],
    });

    const dto = await loadOrderDTO(tx, id, user.id);
    await tx.commit();
    return dto;
  } catch (err) {
    await tx.rollback();
    throw err;
  }
}

export async function advanceOrderForDemo(user: AuthUser, orderId: string): Promise<OrderDTO> {
  const db = await getDb();
  const id = orderId.trim().toUpperCase();
  const tx = await db.transaction('write');
  try {
    await reconcileOrderStatusWithExecutor(tx, id, user.id);
    const res = await tx.execute({
      sql: `SELECT status FROM orders WHERE id = ? AND user_id = ?`,
      args: [id, user.id],
    });
    if (res.rows.length === 0) {
      throw new DomainError('NOT_FOUND', `Order ${id} not found.`, 404);
    }
    const current = String(res.rows[0].status) as OrderStatus;
    const idx = ORDER_LIFECYCLE.indexOf(current);
    if (idx >= 0 && idx < ORDER_LIFECYCLE.length - 1) {
      const nextStatus = ORDER_LIFECYCLE[idx + 1];
      const now = Date.now();
      await tx.execute({
        sql: `UPDATE orders SET status = ?, updated_at = ? WHERE id = ? AND user_id = ?`,
        args: [nextStatus, now, id, user.id],
      });
      await tx.execute({
        sql: `INSERT INTO order_events (id, order_id, status, message, created_at)
              VALUES (?, ?, ?, ?, ?) ON CONFLICT (order_id, status) DO NOTHING`,
        args: [`ev_${crypto.randomBytes(8).toString('hex')}`, id, nextStatus, STAGE_MESSAGES[nextStatus], now],
      });
    }
    const dto = await loadOrderDTO(tx, id, user.id);
    await tx.commit();
    return dto;
  } catch (err) {
    await tx.rollback();
    throw err;
  }
}

/**
 * G2 Preference Memory: summarize the user's most frequently ordered restaurants & dishes.
 */
export async function getUserUsualOrders(user: AuthUser): Promise<
  Array<{
    restaurant_id: string;
    restaurant_name: string;
    dish_id: string;
    dish_name: string;
    times_ordered: number;
  }>
> {
  const db = await getDb();
  const res = await db.execute({
    sql: `SELECT o.restaurant_id, r.name as r_name, oi.dish_id, oi.dish_name, COUNT(*) as cnt
          FROM orders o
          JOIN order_items oi ON oi.order_id = o.id
          JOIN restaurants r ON r.id = o.restaurant_id
          WHERE o.user_id = ? AND o.status != 'CANCELLED'
          GROUP BY o.restaurant_id, r.name, oi.dish_id, oi.dish_name
          ORDER BY cnt DESC, MAX(o.created_at) DESC
          LIMIT 3`,
    args: [user.id],
  });
  return res.rows.map((r) => ({
    restaurant_id: String(r.restaurant_id),
    restaurant_name: formatRestaurantName(String(r.r_name), 96),
    dish_id: String(r.dish_id),
    dish_name: sanitizeVendorShort(String(r.dish_name), 100),
    times_ordered: Number(r.cnt),
  }));
}
