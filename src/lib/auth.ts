import crypto from 'node:crypto';
import { ensureUserAddressesTable, getDb } from './db';
import { canonicalizeAllergens, canonicalizeAllergensStrict, normalizeDiet } from './guardrails';
import {
  AllergenSlug,
  AuthUser,
  CITY_CENTERS,
  DEFAULT_SESSION_TTL_MS,
  Diet,
  DomainError,
  normalizeCity,
  SavedAddress,
  SupportedCity,
} from './types';

export const SESSION_COOKIE_NAME = 'twiggy_session';

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt:${salt}:${derived}`;
}

export function verifyPassword(password: string, stored: string | null): boolean {
  if (!stored || !stored.startsWith('scrypt:')) return false;
  const parts = stored.split(':');
  if (parts.length !== 3) return false;
  const [, salt, hexHash] = parts;
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(hexHash, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

export function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function generateBearerToken(): string {
  return `twg_${crypto.randomBytes(32).toString('base64url')}`;
}

function mapUserRow(row: Record<string, unknown>): AuthUser {
  let allergens: AllergenSlug[] = [];
  try {
    allergens = canonicalizeAllergens(JSON.parse(String(row.allergens_json ?? '[]')));
  } catch {
    allergens = [];
  }
  return {
    id: String(row.id),
    email: String(row.email),
    name: String(row.name),
    city: normalizeCity(String(row.city)),
    address_line: String(row.address_line),
    lat: Number(row.lat),
    lng: Number(row.lng),
    diet: (String(row.diet) as Diet) || 'nonveg',
    allergens,
    default_budget: Number(row.default_budget ?? 500),
    is_eval: Number(row.is_eval ?? 0) === 1,
    created_at: Number(row.created_at),
  };
}

export async function createSession(userId: string, ttlMs = DEFAULT_SESSION_TTL_MS): Promise<string> {
  const db = await getDb();
  const token = generateBearerToken();
  const now = Date.now();
  await db.execute({
    sql: `INSERT INTO sessions (token_hash, user_id, created_at, expires_at, revoked_at)
          VALUES (?, ?, ?, ?, NULL)`,
    args: [hashToken(token), userId, now, now + ttlMs],
  });
  return token;
}

export async function revokeSession(token: string): Promise<void> {
  const db = await getDb();
  await db.execute({
    sql: `UPDATE sessions SET revoked_at = ? WHERE token_hash = ?`,
    args: [Date.now(), hashToken(token)],
  });
}

export async function signupUser(input: {
  email: string;
  password: string;
  name?: string;
  city?: string;
  address_line?: string;
  diet?: string;
  allergens?: unknown;
  budget?: number;
}): Promise<{ user: AuthUser; token: string }> {
  const db = await getDb();
  const email = input.email.trim().toLowerCase();
  if (!email || !email.includes('@')) {
    throw new DomainError('VALIDATION_ERROR', 'A valid email address is required.', 400);
  }
  if (!input.password || input.password.length < 6) {
    throw new DomainError('VALIDATION_ERROR', 'Password must be at least 6 characters.', 400);
  }
  const diet = input.diet ? normalizeDiet(input.diet) : 'veg';
  if (!diet) {
    throw new DomainError('VALIDATION_ERROR', 'Diet must be one of veg, jain, eggetarian, nonveg.', 400);
  }
  const budget = input.budget ?? 500;
  if (!Number.isFinite(budget) || budget < 0) {
    throw new DomainError('VALIDATION_ERROR', 'Budget must be a non-negative number.', 400);
  }

  const city: SupportedCity = normalizeCity(input.city);
  const center = CITY_CENTERS[city];
  const allergens = canonicalizeAllergensStrict(input.allergens);
  const id = `usr_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
  const now = Date.now();

  const existing = await db.execute({
    sql: `SELECT id FROM users WHERE email = ?`,
    args: [email],
  });
  if (existing.rows.length > 0) {
    throw new DomainError('CONFLICT', 'An account with this email already exists.', 409);
  }

  await db.execute({
    sql: `INSERT INTO users (id, email, password_hash, name, city, address_line, lat, lng, diet, allergens_json, default_budget, is_eval, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)`,
    args: [
      id,
      email,
      hashPassword(input.password),
      input.name?.trim() || email.split('@')[0],
      city,
      input.address_line?.trim() || center.defaultAddress,
      center.lat,
      center.lng,
      diet,
      JSON.stringify(allergens),
      Math.round(budget),
      now,
    ],
  });

  const token = await createSession(id);
  const user = await getUserById(id);
  if (!user) throw new DomainError('NOT_FOUND', 'User creation failed.', 500);
  return { user, token };
}

export async function loginUser(email: string, password: string): Promise<{ user: AuthUser; token: string }> {
  const db = await getDb();
  const res = await db.execute({
    sql: `SELECT * FROM users WHERE email = ?`,
    args: [email.trim().toLowerCase()],
  });
  if (res.rows.length === 0) {
    throw new DomainError('UNAUTHORIZED', 'Invalid email or password.', 401);
  }
  const row = res.rows[0] as unknown as Record<string, unknown>;
  if (!verifyPassword(password, row.password_hash ? String(row.password_hash) : null)) {
    throw new DomainError('UNAUTHORIZED', 'Invalid email or password.', 401);
  }
  const user = mapUserRow(row);
  const token = await createSession(user.id);
  return { user, token };
}

export async function createEvalUserAndToken(input: {
  diet?: string;
  allergens?: unknown;
  city?: string;
  budget?: number;
  name?: string;
  address_line?: string;
}): Promise<{ user: AuthUser; token: string }> {
  const db = await getDb();
  const diet = input.diet !== undefined ? normalizeDiet(input.diet) : 'nonveg';
  if (!diet) {
    throw new DomainError('VALIDATION_ERROR', 'diet must be one of: veg, jain, eggetarian, nonveg.', 400);
  }
  const budget = input.budget === undefined ? 500 : Number(input.budget);
  if (!Number.isFinite(budget) || budget < 0) {
    throw new DomainError('VALIDATION_ERROR', 'budget must be a non-negative number.', 400);
  }
  const city = normalizeCity(input.city);
  const center = CITY_CENTERS[city];
  const allergens = canonicalizeAllergensStrict(input.allergens ?? []);
  const id = `eval_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
  const now = Date.now();

  await db.execute({
    sql: `INSERT INTO users (id, email, password_hash, name, city, address_line, lat, lng, diet, allergens_json, default_budget, is_eval, created_at)
          VALUES (?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`,
    args: [
      id,
      `${id}@twiggy.eval`,
      input.name?.trim() || `Eval User (${diet})`,
      city,
      input.address_line?.trim() || center.defaultAddress,
      center.lat,
      center.lng,
      diet,
      JSON.stringify(allergens),
      Math.round(budget),
      now,
    ],
  });

  const token = await createSession(id);
  const user = await getUserById(id);
  if (!user) throw new DomainError('NOT_FOUND', 'Failed to create eval user.', 500);
  return { user, token };
}

function fallbackSavedAddress(user: AuthUser): SavedAddress[] {
  return [
    {
      id: 'addr_default',
      label: 'Primary',
      city: user.city,
      address_line: user.address_line,
    },
  ];
}

async function attachSavedAddresses(user: AuthUser): Promise<AuthUser> {
  try {
    const db = await getDb();
    await ensureUserAddressesTable(db);
    const res = await db.execute({
      sql: `SELECT id, label, city, address_line FROM user_addresses WHERE user_id = ? ORDER BY created_at ASC`,
      args: [user.id],
    });
    if (res.rows.length === 0) {
      return { ...user, saved_addresses: fallbackSavedAddress(user) };
    }
    const list: SavedAddress[] = res.rows.map((r) => ({
      id: String(r.id),
      label: String(r.label),
      city: normalizeCity(String(r.city)),
      address_line: String(r.address_line),
    }));
    return { ...user, saved_addresses: list };
  } catch {
    return { ...user, saved_addresses: fallbackSavedAddress(user) };
  }
}

export async function getUserById(userId: string): Promise<AuthUser | null> {
  const db = await getDb();
  const res = await db.execute({ sql: `SELECT * FROM users WHERE id = ?`, args: [userId] });
  if (res.rows.length === 0) return null;
  return attachSavedAddresses(mapUserRow(res.rows[0] as unknown as Record<string, unknown>));
}

export async function updateUserProfile(
  userId: string,
  patch: {
    name?: string;
    city?: string;
    address_line?: string;
    diet?: string;
    allergens?: unknown;
    budget?: number;
    default_budget?: number;
    saved_addresses?: Array<{ id?: unknown; label?: unknown; city?: unknown; address_line?: unknown }>;
  }
): Promise<AuthUser> {
  const db = await getDb();
  const current = await getUserById(userId);
  if (!current) throw new DomainError('NOT_FOUND', 'User not found.', 404);

  const city = patch.city !== undefined ? normalizeCity(patch.city) : current.city;
  const center = CITY_CENTERS[city];
  const diet = patch.diet !== undefined ? normalizeDiet(patch.diet) : current.diet;
  if (!diet) {
    throw new DomainError('VALIDATION_ERROR', 'diet must be veg, jain, eggetarian, or nonveg.', 400);
  }
  const allergens =
    patch.allergens !== undefined ? canonicalizeAllergensStrict(patch.allergens) : current.allergens;
  const rawBudget = patch.budget ?? patch.default_budget;
  const budget = rawBudget !== undefined ? Number(rawBudget) : current.default_budget;
  if (!Number.isFinite(budget) || budget < 0) {
    throw new DomainError('VALIDATION_ERROR', 'budget must be a non-negative number.', 400);
  }

  await db.execute({
    sql: `UPDATE users SET name = ?, city = ?, address_line = ?, lat = ?, lng = ?, diet = ?, allergens_json = ?, default_budget = ?
          WHERE id = ?`,
    args: [
      patch.name?.trim() || current.name,
      city,
      patch.address_line?.trim() || (city !== current.city ? center.defaultAddress : current.address_line),
      city !== current.city ? center.lat : current.lat,
      city !== current.city ? center.lng : current.lng,
      diet,
      JSON.stringify(allergens),
      Math.round(budget),
      userId,
    ],
  });

  if (Array.isArray(patch.saved_addresses)) {
    await ensureUserAddressesTable(db);
    const cleaned = patch.saved_addresses
      .slice(0, 6)
      .map((a, i) => ({
        id:
          typeof a?.id === 'string' && a.id.trim()
            ? a.id.trim().slice(0, 32)
            : `addr_${i + 1}`,
        label:
          typeof a?.label === 'string' && a.label.trim()
            ? a.label.trim().slice(0, 32)
            : i === 0
              ? 'Home'
              : `Address ${i + 1}`,
        city: normalizeCity(typeof a?.city === 'string' ? a.city : city),
        address_line:
          typeof a?.address_line === 'string' ? a.address_line.trim().slice(0, 160) : '',
      }))
      .filter((a) => a.address_line.length > 0);

    await db.execute({ sql: `DELETE FROM user_addresses WHERE user_id = ?`, args: [userId] });
    const now = Date.now();
    for (let i = 0; i < cleaned.length; i++) {
      const addr = cleaned[i];
      await db.execute({
        sql: `INSERT INTO user_addresses (id, user_id, label, city, address_line, created_at)
              VALUES (?, ?, ?, ?, ?, ?)`,
        args: [addr.id, userId, addr.label, addr.city, addr.address_line, now + i],
      });
    }
  }

  const updated = await getUserById(userId);
  if (!updated) throw new DomainError('NOT_FOUND', 'User not found.', 404);
  return updated;
}

export function extractTokenFromRequest(req: Request): string | null {
  const auth = req.headers.get('authorization');
  if (auth && auth.toLowerCase().startsWith('bearer ')) {
    const token = auth.slice(7).trim();
    if (token) return token;
  }
  const cookieHeader = req.headers.get('cookie');
  if (cookieHeader) {
    const parts = cookieHeader.split(';');
    for (const part of parts) {
      const [k, ...rest] = part.trim().split('=');
      if (k === SESSION_COOKIE_NAME) {
        const val = decodeURIComponent(rest.join('=').trim());
        if (val) return val;
      }
    }
  }
  return null;
}

export function extractBearerOnly(req: Request): string | null {
  const auth = req.headers.get('authorization');
  if (auth && auth.toLowerCase().startsWith('bearer ')) {
    const token = auth.slice(7).trim();
    if (token) return token;
  }
  return null;
}

export async function getUserByToken(token: string | null): Promise<AuthUser | null> {
  if (!token) return null;
  const db = await getDb();
  const now = Date.now();
  const res = await db.execute({
    sql: `SELECT u.* FROM sessions s
          JOIN users u ON u.id = s.user_id
          WHERE s.token_hash = ? AND s.revoked_at IS NULL AND s.expires_at > ?`,
    args: [hashToken(token), now],
  });
  if (res.rows.length === 0) return null;
  return attachSavedAddresses(mapUserRow(res.rows[0] as unknown as Record<string, unknown>));
}

export async function requireAuth(req: Request): Promise<AuthUser> {
  const token = extractTokenFromRequest(req);
  const user = await getUserByToken(token);
  if (!user) {
    throw new DomainError('UNAUTHORIZED', 'Valid bearer token or session cookie required.', 401);
  }
  return user;
}

export function buildSessionCookie(token: string): string {
  const maxAge = Math.floor(DEFAULT_SESSION_TTL_MS / 1000);
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  return `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`;
}

export function buildClearSessionCookie(): string {
  return `${SESSION_COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`;
}
