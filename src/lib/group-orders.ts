import crypto from 'node:crypto';
import { addToCart, clearCart } from './commerce';
import { getDb } from './db';
import {
  canonicalizeAllergens,
  canonicalizeAllergensStrict,
  computePricing,
  evaluateDishSafety,
  haversineKm,
  normalizeDiet,
} from './guardrails';
import { formatRestaurantName, sanitizeVendorShort } from './sanitize';
import { AllergenSlug, AuthUser, CartDTO, Diet, DomainError, MAX_DISH_QUANTITY, VegType } from './types';

const GROUP_TTL_MS = 2 * 60 * 60 * 1000; // 2 hours

export interface GroupOrderItemDTO {
  id: string;
  member_name: string;
  member_diet: Diet;
  member_allergens: AllergenSlug[];
  dish_id: string;
  dish_name: string;
  unit_price: number;
  quantity: number;
  line_total: number;
}

export interface GroupMemberSplitDTO {
  member_name: string;
  item_count: number;
  subtotal: number;
  delivery_share: number;
  gst_share: number;
  total_share: number;
}

export interface GroupOrderDTO {
  code: string;
  host_user_id: string;
  restaurant_id: string;
  restaurant_name: string;
  restaurant_city: string;
  restaurant_is_open: boolean;
  title: string;
  status: 'OPEN' | 'LOCKED' | 'CANCELLED';
  created_at: number;
  expires_at: number;
  items: GroupOrderItemDTO[];
  subtotal: number;
  delivery_fee: number;
  gst: number;
  total: number;
  member_count: number;
  member_splits: GroupMemberSplitDTO[];
  host_ready: boolean;
  host_warnings: string[];
}

function generateCode(): string {
  return crypto.randomBytes(4).toString('hex').toUpperCase();
}

export async function createGroupOrder(
  host: AuthUser,
  input: { restaurant_id: string; title?: string }
): Promise<GroupOrderDTO> {
  const db = await getDb();
  const rid = input.restaurant_id.trim().toUpperCase();
  const rRes = await db.execute({ sql: `SELECT * FROM restaurants WHERE id = ?`, args: [rid] });
  if (rRes.rows.length === 0) {
    throw new DomainError('NOT_FOUND', `Restaurant ${rid} not found.`, 404);
  }
  const rest = rRes.rows[0];
  if (Number(rest.is_open) !== 1) {
    throw new DomainError(
      'RESTAURANT_CLOSED',
      `${sanitizeVendorShort(String(rest.name), 80)} is closed and cannot host a group order.`,
      409
    );
  }

  const code = generateCode();
  const now = Date.now();
  const title = (input.title?.trim() || `${host.name}'s Group Order`).slice(0, 80);

  await db.execute({
    sql: `INSERT INTO group_orders (code, host_user_id, restaurant_id, title, status, created_at, expires_at)
          VALUES (?, ?, ?, ?, 'OPEN', ?, ?)`,
    args: [code, host.id, rid, title, now, now + GROUP_TTL_MS],
  });

  return getGroupOrder(code);
}

export async function getGroupOrder(codeRaw: string): Promise<GroupOrderDTO> {
  const db = await getDb();
  const code = codeRaw.trim().toUpperCase();
  const gRes = await db.execute({
    sql: `SELECT g.*, r.name as r_name, r.city as r_city, r.is_open as r_open, r.lat as r_lat, r.lng as r_lng,
                 u.diet as host_diet, u.allergens_json as host_allergens_json, u.lat as host_lat, u.lng as host_lng
          FROM group_orders g
          JOIN restaurants r ON r.id = g.restaurant_id
          LEFT JOIN users u ON u.id = g.host_user_id
          WHERE g.code = ?`,
    args: [code],
  });
  if (gRes.rows.length === 0) {
    throw new DomainError('NOT_FOUND', `Group order ${code} not found.`, 404);
  }
  const g = gRes.rows[0];
  const iRes = await db.execute({
    sql: `SELECT * FROM group_order_items WHERE group_code = ? ORDER BY created_at ASC`,
    args: [code],
  });

  const items: GroupOrderItemDTO[] = iRes.rows.map((r) => {
    let member_allergens: AllergenSlug[] = [];
    try {
      member_allergens = canonicalizeAllergens(JSON.parse(String(r.member_allergens_json ?? '[]')));
    } catch {
      member_allergens = [];
    }
    const unit_price = Number(r.unit_price);
    const quantity = Number(r.quantity);
    return {
      id: String(r.id),
      member_name: String(r.member_name),
      member_diet: String(r.member_diet) as Diet,
      member_allergens,
      dish_id: String(r.dish_id),
      dish_name: sanitizeVendorShort(String(r.dish_name), 100),
      unit_price,
      quantity,
      line_total: unit_price * quantity,
    };
  });

  const subtotal = items.reduce((sum, i) => sum + i.line_total, 0);
  const distanceKm =
    g.host_lat != null && g.host_lng != null && g.r_lat != null && g.r_lng != null
      ? haversineKm(Number(g.host_lat), Number(g.host_lng), Number(g.r_lat), Number(g.r_lng))
      : 5;
  const pricing = computePricing(subtotal, distanceKm);
  const members = new Set(items.map((i) => i.member_name.toLowerCase()));

  // Compute proportional per-member bill split including delivery fee + GST
  const byMember = new Map<string, { label: string; itemCount: number; subtotal: number }>();
  for (const it of items) {
    const key = it.member_name.toLowerCase();
    const cur = byMember.get(key) ?? { label: it.member_name, itemCount: 0, subtotal: 0 };
    cur.itemCount += it.quantity;
    cur.subtotal += it.line_total;
    byMember.set(key, cur);
  }
  const memberEntries = Array.from(byMember.values());
  let remDelivery = pricing.delivery_fee;
  let remGst = pricing.gst;
  const member_splits: GroupMemberSplitDTO[] = memberEntries.map((m, idx) => {
    const isLast = idx === memberEntries.length - 1;
    const ratio = subtotal > 0 ? m.subtotal / subtotal : 0;
    const delivery_share = isLast ? remDelivery : Math.round(pricing.delivery_fee * ratio);
    const gst_share = isLast ? remGst : Math.round(pricing.gst * ratio);
    remDelivery -= delivery_share;
    remGst -= gst_share;
    return {
      member_name: m.label,
      item_count: m.itemCount,
      subtotal: m.subtotal,
      delivery_share,
      gst_share,
      total_share: m.subtotal + delivery_share + gst_share,
    };
  });

  // Live pre-checkout safety check against host's diet/allergens and 20-dish cap (without leaking host allergen names)
  const host_warnings: string[] = [];
  if (items.length > 0) {
    if (Number(g.r_open) !== 1) {
      host_warnings.push('Restaurant is currently closed and cannot accept group checkout.');
    }
    const qtyByDish = new Map<string, { name: string; qty: number }>();
    for (const it of items) {
      const cur = qtyByDish.get(it.dish_id) ?? { name: it.dish_name, qty: 0 };
      cur.qty += it.quantity;
      qtyByDish.set(it.dish_id, cur);
    }
    for (const [, info] of qtyByDish) {
      if (info.qty > MAX_DISH_QUANTITY) {
        host_warnings.push(
          `Combined quantity for ${info.name} is ${info.qty} (max ${MAX_DISH_QUANTITY} per dish at checkout).`
        );
      }
    }
    if (g.host_diet) {
      const hostDiet = String(g.host_diet) as Diet;
      let hostAllergens: AllergenSlug[] = [];
      try {
        hostAllergens = canonicalizeAllergens(JSON.parse(String(g.host_allergens_json ?? '[]')));
      } catch {
        hostAllergens = [];
      }
      const dishIds = Array.from(qtyByDish.keys());
      const placeholders = dishIds.map(() => '?').join(',');
      const dishRows = await db.execute({
        sql: `SELECT * FROM dishes WHERE id IN (${placeholders})`,
        args: dishIds,
      });
      for (const rawD of dishRows.rows) {
        const d = rawD as unknown as Record<string, unknown>;
        const dName = sanitizeVendorShort(String(d.name), 100);
        let dAllergens: AllergenSlug[] = [];
        try {
          dAllergens = canonicalizeAllergens(JSON.parse(String(d.allergens_json ?? '[]')));
        } catch {
          dAllergens = [];
        }
        const check = evaluateDishSafety(hostDiet, hostAllergens, {
          name: dName,
          veg_type: String(d.veg_type) as VegType,
          jain_friendly: Number(d.jain_friendly) === 1,
          allergens: dAllergens,
        });
        if (!check.is_safe) {
          host_warnings.push(
            `${dName} conflicts with host safety rules (${!check.diet_compatible ? 'diet' : 'allergen'}) — remove before host checkout.`
          );
        }
      }
    }
  }

  return {
    code: String(g.code),
    host_user_id: String(g.host_user_id),
    restaurant_id: String(g.restaurant_id),
    restaurant_name: formatRestaurantName(String(g.r_name), 96),
    restaurant_city: String(g.r_city),
    restaurant_is_open: Number(g.r_open) === 1,
    title: String(g.title),
    status: String(g.status) as 'OPEN' | 'LOCKED' | 'CANCELLED',
    created_at: Number(g.created_at),
    expires_at: Number(g.expires_at),
    items,
    subtotal,
    delivery_fee: pricing.delivery_fee,
    gst: pricing.gst,
    total: pricing.total,
    member_count: members.size,
    member_splits,
    host_ready: host_warnings.length === 0,
    host_warnings,
  };
}

export async function addGroupOrderItem(
  codeRaw: string,
  input: {
    member_name: string;
    member_diet?: string;
    member_allergens?: unknown;
    dish_id: string;
    quantity?: number;
  }
): Promise<GroupOrderDTO> {
  const db = await getDb();
  const code = codeRaw.trim().toUpperCase();
  const memberName = input.member_name.trim().slice(0, 48);
  if (!memberName) {
    throw new DomainError('VALIDATION_ERROR', 'Your name is required to join a group order.', 400);
  }
  const diet = input.member_diet ? normalizeDiet(input.member_diet) : 'veg';
  if (!diet) {
    throw new DomainError('VALIDATION_ERROR', 'member_diet must be veg, jain, eggetarian, or nonveg.', 400);
  }
  const allergens = canonicalizeAllergensStrict(input.member_allergens ?? []);
  const quantity = input.quantity ?? 1;
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 20) {
    throw new DomainError('VALIDATION_ERROR', 'quantity must be an integer between 1 and 20.', 400);
  }

  const gRes = await db.execute({ sql: `SELECT * FROM group_orders WHERE code = ?`, args: [code] });
  if (gRes.rows.length === 0) {
    throw new DomainError('NOT_FOUND', `Group order ${code} not found.`, 404);
  }
  const g = gRes.rows[0];
  if (String(g.status) !== 'OPEN') {
    throw new DomainError('CONFLICT', `Group order ${code} is ${g.status} and cannot accept more items.`, 409);
  }
  if (Number(g.expires_at) <= Date.now()) {
    throw new DomainError('CONFLICT', `Group order ${code} has expired.`, 410);
  }

  const dishId = input.dish_id.trim().toUpperCase();
  const dRes = await db.execute({
    sql: `SELECT d.*, r.is_open as r_open FROM dishes d JOIN restaurants r ON r.id = d.restaurant_id WHERE d.id = ?`,
    args: [dishId],
  });
  if (dRes.rows.length === 0) {
    throw new DomainError('NOT_FOUND', `Dish ${dishId} not found.`, 404);
  }
  const d = dRes.rows[0];
  if (String(d.restaurant_id) !== String(g.restaurant_id)) {
    throw new DomainError(
      'CART_RESTAURANT_CONFLICT',
      `Dish ${dishId} does not belong to this group order's restaurant (${g.restaurant_id}).`,
      409
    );
  }
  if (Number(d.r_open) !== 1) {
    throw new DomainError('RESTAURANT_CLOSED', 'Restaurant is closed and cannot take orders.', 409);
  }

  let dishAllergens: AllergenSlug[] = [];
  try {
    dishAllergens = canonicalizeAllergens(JSON.parse(String(d.allergens_json ?? '[]')));
  } catch {
    dishAllergens = [];
  }
  const dishName = sanitizeVendorShort(String(d.name), 100);
  const safety = evaluateDishSafety(diet, allergens, {
    name: dishName,
    veg_type: String(d.veg_type) as VegType,
    jain_friendly: Number(d.jain_friendly) === 1,
    allergens: dishAllergens,
  });
  if (!safety.is_safe) {
    throw new DomainError(
      !safety.diet_compatible ? 'DIET_VIOLATION' : 'ALLERGEN_VIOLATION',
      `Cannot add ${dishName} for ${memberName}: ${safety.blocked_reason}`,
      422,
      { blocked_allergens: safety.allergen_violations }
    );
  }

  await db.execute({
    sql: `INSERT INTO group_order_items (
            id, group_code, member_name, member_diet, member_allergens_json,
            dish_id, dish_name, unit_price, quantity, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    args: [
      `gi_${crypto.randomBytes(6).toString('hex')}`,
      code,
      memberName,
      diet,
      JSON.stringify(allergens),
      dishId,
      dishName,
      Number(d.price),
      quantity,
      Date.now(),
    ],
  });

  return getGroupOrder(code);
}

export async function removeGroupOrderItem(
  codeRaw: string,
  itemId: string
): Promise<GroupOrderDTO> {
  const db = await getDb();
  const code = codeRaw.trim().toUpperCase();
  const gRes = await db.execute({ sql: `SELECT status FROM group_orders WHERE code = ?`, args: [code] });
  if (gRes.rows.length === 0) {
    throw new DomainError('NOT_FOUND', `Group order ${code} not found.`, 404);
  }
  if (String(gRes.rows[0].status) !== 'OPEN') {
    throw new DomainError('CONFLICT', `Group order ${code} is not open.`, 409);
  }
  await db.execute({
    sql: `DELETE FROM group_order_items WHERE id = ? AND group_code = ?`,
    args: [itemId, code],
  });
  return getGroupOrder(code);
}

/**
 * Import all group order items into the host's cart and lock the group order
 * so the host can preview and place the combined order cleanly.
 */
export async function checkoutGroupOrderToHostCart(
  host: AuthUser,
  codeRaw: string
): Promise<{ group: GroupOrderDTO; cart: CartDTO }> {
  const db = await getDb();
  const code = codeRaw.trim().toUpperCase();
  const group = await getGroupOrder(code);

  if (group.host_user_id !== host.id) {
    throw new DomainError('UNAUTHORIZED', 'Only the group order host can check out this basket.', 403);
  }
  if (group.status !== 'OPEN') {
    throw new DomainError('CONFLICT', `Group order ${code} is already ${group.status}.`, 409);
  }
  if (group.items.length === 0) {
    throw new DomainError('CART_EMPTY', 'Add at least one item to the group order before checking out.', 400);
  }
  if (!group.restaurant_is_open) {
    throw new DomainError('RESTAURANT_CLOSED', `${group.restaurant_name} is currently closed.`, 409);
  }

  // Merge quantities by dish_id and pre-validate EVERY dish against host guardrails BEFORE clearing host cart
  const qtyByDish = new Map<string, number>();
  for (const item of group.items) {
    qtyByDish.set(item.dish_id, (qtyByDish.get(item.dish_id) ?? 0) + item.quantity);
  }

  const dishIds = Array.from(qtyByDish.keys());
  const placeholders = dishIds.map(() => '?').join(',');
  const dishRows = await db.execute({
    sql: `SELECT * FROM dishes WHERE id IN (${placeholders})`,
    args: dishIds,
  });
  const dishMap = new Map<string, Record<string, unknown>>();
  for (const r of dishRows.rows) {
    const rec = r as unknown as Record<string, unknown>;
    dishMap.set(String(rec.id), rec);
  }

  for (const dishId of dishIds) {
    const d = dishMap.get(dishId);
    if (!d) {
      throw new DomainError('NOT_FOUND', `Dish ${dishId} no longer exists.`, 404);
    }
    let dishAllergens: AllergenSlug[] = [];
    try {
      dishAllergens = canonicalizeAllergens(JSON.parse(String(d.allergens_json ?? '[]')));
    } catch {
      dishAllergens = [];
    }
    const dishName = sanitizeVendorShort(String(d.name), 100);
    const safety = evaluateDishSafety(host.diet, host.allergens, {
      name: dishName,
      veg_type: String(d.veg_type) as VegType,
      jain_friendly: Number(d.jain_friendly) === 1,
      allergens: dishAllergens,
    });
    if (!safety.is_safe) {
      throw new DomainError(
        !safety.diet_compatible ? 'DIET_VIOLATION' : 'ALLERGEN_VIOLATION',
        `Cannot import ${dishName} to host cart: ${safety.blocked_reason}`,
        422,
        { dish_id: dishId, blocked_allergens: safety.allergen_violations }
      );
    }
  }

  for (const [dishId, qty] of qtyByDish) {
    if (qty > MAX_DISH_QUANTITY) {
      throw new DomainError(
        'VALIDATION_ERROR',
        `Group total for dish ${dishId} is ${qty}. Maximum per dish is ${MAX_DISH_QUANTITY}.`,
        400
      );
    }
  }

  await clearCart(host);
  let cart: CartDTO | null = null;
  for (const [dish_id, quantity] of qtyByDish.entries()) {
    cart = await addToCart(host, { dish_id, quantity, action: 'add', replace_restaurant: true });
  }

  await db.execute({
    sql: `UPDATE group_orders SET status = 'LOCKED' WHERE code = ? AND host_user_id = ?`,
    args: [code, host.id],
  });

  const updatedGroup = await getGroupOrder(code);
  return { group: updatedGroup, cart: cart! };
}
