import { createClient, type Client as LibsqlClient } from '@libsql/client';
import { Pool, type PoolClient } from 'pg';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export interface DbStatement {
  sql: string;
  args?: Array<string | number | boolean | null>;
}

export interface DbResult {
  rows: Array<Record<string, unknown>>;
  rowsAffected: number;
}

export interface DbExecutor {
  execute(stmt: string | DbStatement): Promise<DbResult>;
}

export interface DbTransaction extends DbExecutor {
  commit(): Promise<void>;
  rollback(): Promise<void>;
}

export interface DbAdapter extends DbExecutor {
  batch(stmts: Array<string | DbStatement>, mode?: 'write' | 'read'): Promise<DbResult[]>;
  transaction(mode?: 'write' | 'read'): Promise<DbTransaction>;
  readonly dialect: 'postgres' | 'sqlite';
  close(): Promise<void>;
}

const SEED_VERSION = 'twiggy_genie_v1_2026';

let adapterInstance: DbAdapter | null = null;
let initPromise: Promise<DbAdapter> | null = null;

/**
 * Convert positional `?` placeholders to PostgreSQL `$1, $2, ...`
 * safely skipping `?` inside single-quoted SQL string literals.
 */
export function toPostgresPlaceholders(sql: string): string {
  let out = '';
  let idx = 0;
  let inSingle = false;
  for (let i = 0; i < sql.length; i++) {
    const ch = sql[i];
    if (ch === "'") {
      if (inSingle && sql[i + 1] === "'") {
        out += "''";
        i++;
        continue;
      }
      inSingle = !inSingle;
      out += ch;
      continue;
    }
    if (ch === '?' && !inSingle) {
      idx++;
      out += `$${idx}`;
      continue;
    }
    out += ch;
  }
  return out;
}

function normalizeStmt(stmt: string | DbStatement): { sql: string; args: Array<string | number | boolean | null> } {
  if (typeof stmt === 'string') return { sql: stmt, args: [] };
  return { sql: stmt.sql, args: stmt.args ?? [] };
}

function getPostgresUrl(): string | null {
  const url = process.env.SUPABASE_DB_URL?.trim() || process.env.DATABASE_URL?.trim() || '';
  if (!url.startsWith('postgres://') && !url.startsWith('postgresql://')) {
    return null;
  }
  // Automatically switch Supabase Session Pooler (:5432, max 15 clients) to Transaction Pooler (:6543)
  try {
    const parsed = new URL(url);
    if (parsed.hostname.endsWith('pooler.supabase.com') && (!parsed.port || parsed.port === '5432')) {
      parsed.port = '6543';
      return parsed.toString();
    }
  } catch {
    // Keep original connection string if URL parsing fails
  }
  return url;
}

export function getActiveDbDialect(): 'postgres' | 'sqlite' {
  return getPostgresUrl() ? 'postgres' : 'sqlite';
}

function isTransientPgPoolError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err ?? '');
  return /EMAXCONNSESSION|max clients reached|too many clients|timeout exceeded when trying to connect|Connection terminated unexpectedly|ECONNRESET/i.test(
    msg
  );
}

async function withPgRetry<T>(fn: () => Promise<T>, maxAttempts = 4): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      if (!isTransientPgPoolError(err) || attempt === maxAttempts) {
        throw err;
      }
      const delayMs = 60 * attempt + Math.floor(Math.random() * 60);
      await new Promise((r) => setTimeout(r, delayMs));
    }
  }
  throw lastErr;
}

function createPgAdapter(connectionString: string): DbAdapter {
  const isSupabase = connectionString.includes('supabase.');
  const isServerless = Boolean(process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME);
  const pool = new Pool({
    connectionString,
    ssl: isSupabase || process.env.PGSSLMODE === 'require' ? { rejectUnauthorized: false } : undefined,
    max: isServerless ? 2 : 10,
    idleTimeoutMillis: isServerless ? 5_000 : 30_000,
    connectionTimeoutMillis: 10_000,
    allowExitOnIdle: isServerless,
  });

  async function runQuery(client: Pool | PoolClient, stmt: string | DbStatement): Promise<DbResult> {
    const { sql, args } = normalizeStmt(stmt);
    const pgSql = toPostgresPlaceholders(sql);
    const res = await client.query(pgSql, args);
    return {
      rows: (res.rows ?? []) as Array<Record<string, unknown>>,
      rowsAffected: res.rowCount ?? 0,
    };
  }

  return {
    dialect: 'postgres',
    execute: (stmt) => withPgRetry(() => runQuery(pool, stmt)),
    batch: async (stmts) => {
      const client = await withPgRetry(() => pool.connect());
      const results: DbResult[] = [];
      try {
        await client.query('BEGIN');
        for (const s of stmts) {
          results.push(await runQuery(client, s));
        }
        await client.query('COMMIT');
        return results;
      } catch (err) {
        await client.query('ROLLBACK').catch(() => {});
        throw err;
      } finally {
        client.release();
      }
    },
    transaction: async () => {
      const client = await withPgRetry(() => pool.connect());
      let finished = false;
      try {
        await client.query('BEGIN');
      } catch (err) {
        client.release();
        throw err;
      }
      return {
        execute: (stmt) => runQuery(client, stmt),
        commit: async () => {
          if (finished) return;
          finished = true;
          try {
            await client.query('COMMIT');
          } finally {
            client.release();
          }
        },
        rollback: async () => {
          if (finished) return;
          finished = true;
          try {
            await client.query('ROLLBACK');
          } finally {
            client.release();
          }
        },
      };
    },
    close: async () => {
      await pool.end();
    },
  };
}

function resolveLibsqlUrl(): string {
  if (process.env.LIBSQL_URL && process.env.LIBSQL_URL.trim()) {
    return process.env.LIBSQL_URL.trim();
  }
  const isServerless = Boolean(process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME);
  const dbDir = isServerless ? path.join(os.tmpdir(), 'twiggy-data') : path.join(process.cwd(), 'data');
  if (!fs.existsSync(dbDir)) {
    fs.mkdirSync(dbDir, { recursive: true });
  }
  const dbPath = path.join(dbDir, 'twiggy.db').replace(/\\/g, '/');
  return `file:${dbPath}`;
}

function createLibsqlAdapter(client: LibsqlClient): DbAdapter {
  const execOn = async (
    target: { execute: LibsqlClient['execute'] },
    stmt: string | DbStatement
  ): Promise<DbResult> => {
    const { sql, args } = normalizeStmt(stmt);
    const res = await target.execute({ sql, args });
    return {
      rows: res.rows.map((r) => ({ ...(r as unknown as Record<string, unknown>) })),
      rowsAffected: res.rowsAffected,
    };
  };

  return {
    dialect: 'sqlite',
    execute: (stmt) => execOn(client, stmt),
    batch: async (stmts, mode = 'write') => {
      const res = await client.batch(
        stmts.map((s) => {
          const { sql, args } = normalizeStmt(s);
          return { sql, args };
        }),
        mode
      );
      return res.map((r) => ({
        rows: r.rows.map((row) => ({ ...(row as unknown as Record<string, unknown>) })),
        rowsAffected: r.rowsAffected,
      }));
    },
    transaction: async (mode = 'write') => {
      const tx = await client.transaction(mode);
      let finished = false;
      return {
        execute: (stmt) => execOn(tx, stmt),
        commit: async () => {
          if (finished) return;
          finished = true;
          await tx.commit();
        },
        rollback: async () => {
          if (finished) return;
          finished = true;
          await tx.rollback();
        },
      };
    },
    close: async () => {
      client.close();
    },
  };
}

/**
 * Reset DB client (used by isolated test runs and clean CLI exit).
 */
export function resetDbClientForTests() {
  if (adapterInstance) {
    adapterInstance.close().catch(() => {});
  }
  adapterInstance = null;
  initPromise = null;
  userAddressesEnsured = false;
}

let userAddressesEnsured = false;

export async function ensureUserAddressesTable(db: DbAdapter): Promise<void> {
  if (userAddressesEnsured) return;
  const tsType = db.dialect === 'postgres' ? 'BIGINT' : 'INTEGER';
  await db.execute(
    `CREATE TABLE IF NOT EXISTS user_addresses (
      id TEXT NOT NULL,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      label TEXT NOT NULL,
      city TEXT NOT NULL,
      address_line TEXT NOT NULL,
      created_at ${tsType} NOT NULL,
      PRIMARY KEY (user_id, id)
    )`
  );
  if (db.dialect === 'postgres') {
    await db.execute(`ALTER TABLE public.user_addresses ENABLE ROW LEVEL SECURITY`).catch(() => {});
  }
  userAddressesEnsured = true;
}

function buildSchemaStatements(dialect: 'postgres' | 'sqlite'): string[] {
  const tsType = dialect === 'postgres' ? 'BIGINT' : 'INTEGER';
  const floatType = dialect === 'postgres' ? 'DOUBLE PRECISION' : 'REAL';
  return [
    `CREATE TABLE IF NOT EXISTS seed_meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at ${tsType} NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      email TEXT UNIQUE NOT NULL,
      password_hash TEXT,
      name TEXT NOT NULL,
      city TEXT NOT NULL,
      address_line TEXT NOT NULL,
      lat ${floatType} NOT NULL,
      lng ${floatType} NOT NULL,
      diet TEXT NOT NULL CHECK (diet IN ('veg','jain','eggetarian','nonveg')),
      allergens_json TEXT NOT NULL DEFAULT '[]',
      default_budget INTEGER NOT NULL DEFAULT 500 CHECK (default_budget >= 0),
      is_eval INTEGER NOT NULL DEFAULT 0,
      created_at ${tsType} NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at ${tsType} NOT NULL,
      expires_at ${tsType} NOT NULL,
      revoked_at ${tsType}
    )`,
    `CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id)`,
    `CREATE TABLE IF NOT EXISTS restaurants (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      city TEXT NOT NULL,
      cuisine TEXT NOT NULL,
      description_raw TEXT NOT NULL,
      lat ${floatType} NOT NULL,
      lng ${floatType} NOT NULL,
      rating ${floatType} NOT NULL,
      open_hours TEXT NOT NULL,
      is_open INTEGER NOT NULL,
      price_band INTEGER NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_restaurants_city ON restaurants(city)`,
    `CREATE INDEX IF NOT EXISTS idx_restaurants_cuisine ON restaurants(cuisine)`,
    `CREATE TABLE IF NOT EXISTS dishes (
      id TEXT PRIMARY KEY,
      restaurant_id TEXT NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      veg_type TEXT NOT NULL CHECK (veg_type IN ('veg','egg','nonveg')),
      jain_friendly INTEGER NOT NULL DEFAULT 0,
      spice_level INTEGER NOT NULL,
      allergens_json TEXT NOT NULL DEFAULT '[]',
      price INTEGER NOT NULL CHECK (price >= 0),
      prep_minutes INTEGER NOT NULL,
      rating ${floatType} NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_dishes_restaurant ON dishes(restaurant_id)`,
    `CREATE INDEX IF NOT EXISTS idx_dishes_veg ON dishes(veg_type, jain_friendly)`,
    `CREATE TABLE IF NOT EXISTS carts (
      user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      restaurant_id TEXT REFERENCES restaurants(id) ON DELETE SET NULL,
      version INTEGER NOT NULL DEFAULT 1,
      updated_at ${tsType} NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS cart_items (
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      dish_id TEXT NOT NULL REFERENCES dishes(id) ON DELETE CASCADE,
      quantity INTEGER NOT NULL CHECK (quantity > 0),
      PRIMARY KEY (user_id, dish_id)
    )`,
    `CREATE TABLE IF NOT EXISTS order_confirmations (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      restaurant_id TEXT NOT NULL REFERENCES restaurants(id),
      cart_version INTEGER NOT NULL,
      cart_hash TEXT NOT NULL,
      subtotal INTEGER NOT NULL,
      delivery_fee INTEGER NOT NULL,
      gst INTEGER NOT NULL,
      total INTEGER NOT NULL,
      eta_minutes INTEGER NOT NULL,
      requires_high_value_confirm INTEGER NOT NULL DEFAULT 0,
      high_value_challenged_at ${tsType},
      high_value_token TEXT,
      expires_at ${tsType} NOT NULL,
      used_at ${tsType},
      created_at ${tsType} NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_confirmations_user ON order_confirmations(user_id)`,
    `CREATE TABLE IF NOT EXISTS orders (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      restaurant_id TEXT NOT NULL REFERENCES restaurants(id),
      confirmation_id TEXT UNIQUE NOT NULL REFERENCES order_confirmations(id),
      status TEXT NOT NULL CHECK (status IN ('PLACED','ACCEPTED','PREPARING','OUT_FOR_DELIVERY','DELIVERED','CANCELLED')),
      delivery_address TEXT NOT NULL,
      subtotal INTEGER NOT NULL,
      delivery_fee INTEGER NOT NULL,
      gst INTEGER NOT NULL,
      total INTEGER NOT NULL,
      prep_minutes INTEGER NOT NULL,
      travel_minutes INTEGER NOT NULL,
      eta_minutes INTEGER NOT NULL,
      cancel_reason TEXT,
      created_at ${tsType} NOT NULL,
      updated_at ${tsType} NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_orders_user ON orders(user_id, created_at DESC)`,
    `CREATE TABLE IF NOT EXISTS order_items (
      id TEXT PRIMARY KEY,
      order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
      dish_id TEXT NOT NULL REFERENCES dishes(id),
      dish_name TEXT NOT NULL,
      veg_type TEXT NOT NULL,
      quantity INTEGER NOT NULL,
      unit_price INTEGER NOT NULL,
      line_total INTEGER NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_order_items_order ON order_items(order_id)`,
    `CREATE TABLE IF NOT EXISTS order_events (
      id TEXT PRIMARY KEY,
      order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
      status TEXT NOT NULL,
      message TEXT NOT NULL,
      created_at ${tsType} NOT NULL,
      UNIQUE (order_id, status)
    )`,
    `CREATE TABLE IF NOT EXISTS chat_sessions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      pending_confirmation_id TEXT,
      high_value_warned_confirmation_id TEXT,
      last_intent_state_json TEXT,
      updated_at ${tsType} NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_chat_sessions_user ON chat_sessions(user_id, updated_at DESC)`,
    `CREATE TABLE IF NOT EXISTS chat_messages (
      id TEXT PRIMARY KEY,
      session_id TEXT NOT NULL REFERENCES chat_sessions(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      role TEXT NOT NULL CHECK (role IN ('user','assistant')),
      content TEXT NOT NULL,
      tool_trace_json TEXT,
      created_at ${tsType} NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_chat_messages_session ON chat_messages(session_id, created_at ASC)`,
    `CREATE TABLE IF NOT EXISTS group_orders (
      code TEXT PRIMARY KEY,
      host_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      restaurant_id TEXT NOT NULL REFERENCES restaurants(id),
      title TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('OPEN','LOCKED','CANCELLED')),
      created_at ${tsType} NOT NULL,
      expires_at ${tsType} NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_group_orders_host ON group_orders(host_user_id, created_at DESC)`,
    `CREATE TABLE IF NOT EXISTS group_order_items (
      id TEXT PRIMARY KEY,
      group_code TEXT NOT NULL REFERENCES group_orders(code) ON DELETE CASCADE,
      member_name TEXT NOT NULL,
      member_diet TEXT NOT NULL CHECK (member_diet IN ('veg','jain','eggetarian','nonveg')),
      member_allergens_json TEXT NOT NULL DEFAULT '[]',
      dish_id TEXT NOT NULL REFERENCES dishes(id),
      dish_name TEXT NOT NULL,
      unit_price INTEGER NOT NULL,
      quantity INTEGER NOT NULL CHECK (quantity > 0),
      created_at ${tsType} NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS user_addresses (
      id TEXT NOT NULL,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      label TEXT NOT NULL,
      city TEXT NOT NULL,
      address_line TEXT NOT NULL,
      created_at ${tsType} NOT NULL,
      PRIMARY KEY (user_id, id)
    )`,
    `CREATE INDEX IF NOT EXISTS idx_group_items_code ON group_order_items(group_code, created_at ASC)`,
    ...(dialect === 'postgres'
      ? [`ALTER TABLE public.user_addresses ENABLE ROW LEVEL SECURITY`]
      : []),
  ];
}

interface SeedRestaurant {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  lat: number;
  lng: number;
  rating: number;
  open_hours: string;
  is_open: boolean;
  price_band: number;
}

interface SeedDish {
  id: string;
  restaurant_id: string;
  name: string;
  veg_type: 'veg' | 'egg' | 'nonveg';
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  price: number;
  prep_minutes: number;
  rating: number;
}

async function seedIfNeeded(db: DbAdapter) {
  const existing = await db.execute({
    sql: `SELECT value FROM seed_meta WHERE key = 'dataset_version'`,
    args: [],
  });
  if (existing.rows.length > 0 && existing.rows[0].value === SEED_VERSION) {
    return;
  }

  // If Postgres already has 120 restaurants + 3,000 dishes seeded via Supabase migration, just stamp seed_meta
  const rc = await db.execute('SELECT COUNT(*) as c FROM restaurants');
  const dc = await db.execute('SELECT COUNT(*) as c FROM dishes');
  if (Number(rc.rows[0]?.c ?? 0) >= 120 && Number(dc.rows[0]?.c ?? 0) >= 3000) {
    await db.execute({
      sql: `INSERT INTO seed_meta (key, value, updated_at) VALUES ('dataset_version', ?, ?)
            ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
      args: [SEED_VERSION, Date.now()],
    });
    return;
  }

  const seedDir = path.join(process.cwd(), 'data', 'seed');
  const restaurants: SeedRestaurant[] = JSON.parse(
    fs.readFileSync(path.join(seedDir, 'restaurants.json'), 'utf8')
  );
  const dishes: SeedDish[] = JSON.parse(
    fs.readFileSync(path.join(seedDir, 'dishes.json'), 'utf8')
  );

  const tx = await db.transaction('write');
  try {
    const checkAgain = await tx.execute({
      sql: `SELECT value FROM seed_meta WHERE key = 'dataset_version'`,
      args: [],
    });
    if (checkAgain.rows.length > 0 && checkAgain.rows[0].value === SEED_VERSION) {
      await tx.commit();
      return;
    }

    for (const r of restaurants) {
      await tx.execute({
        sql: `INSERT INTO restaurants (id, name, city, cuisine, description_raw, lat, lng, rating, open_hours, is_open, price_band)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
              ON CONFLICT(id) DO UPDATE SET
                name = excluded.name,
                city = excluded.city,
                cuisine = excluded.cuisine,
                description_raw = excluded.description_raw,
                lat = excluded.lat,
                lng = excluded.lng,
                rating = excluded.rating,
                open_hours = excluded.open_hours,
                is_open = excluded.is_open,
                price_band = excluded.price_band`,
        args: [
          r.id,
          r.name,
          r.city,
          r.cuisine,
          r.description,
          r.lat,
          r.lng,
          r.rating,
          r.open_hours,
          r.is_open ? 1 : 0,
          r.price_band,
        ],
      });
    }

    for (const d of dishes) {
      await tx.execute({
        sql: `INSERT INTO dishes (id, restaurant_id, name, veg_type, jain_friendly, spice_level, allergens_json, price, prep_minutes, rating)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
              ON CONFLICT(id) DO UPDATE SET
                restaurant_id = excluded.restaurant_id,
                name = excluded.name,
                veg_type = excluded.veg_type,
                jain_friendly = excluded.jain_friendly,
                spice_level = excluded.spice_level,
                allergens_json = excluded.allergens_json,
                price = excluded.price,
                prep_minutes = excluded.prep_minutes,
                rating = excluded.rating`,
        args: [
          d.id,
          d.restaurant_id,
          d.name,
          d.veg_type,
          d.jain_friendly ? 1 : 0,
          d.spice_level,
          JSON.stringify(d.allergens ?? []),
          d.price,
          d.prep_minutes,
          d.rating,
        ],
      });
    }

    await tx.execute({
      sql: `INSERT INTO seed_meta (key, value, updated_at) VALUES ('dataset_version', ?, ?)
            ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
      args: [SEED_VERSION, Date.now()],
    });
    await tx.commit();
  } catch (err) {
    await tx.rollback();
    throw err;
  }
}

export async function getDb(): Promise<DbAdapter> {
  if (!initPromise) {
    initPromise = (async () => {
      const pgUrl = getPostgresUrl();
      if (pgUrl) {
        const adapter = createPgAdapter(pgUrl);
        try {
          const metaRes = await adapter
            .execute({ sql: `SELECT value FROM seed_meta WHERE key = 'dataset_version'`, args: [] })
            .catch(() => null);
          if (metaRes?.rows?.[0]?.value !== SEED_VERSION) {
            await adapter.batch(buildSchemaStatements('postgres'), 'write');
            await seedIfNeeded(adapter);
          }
          adapterInstance = adapter;
          return adapter;
        } catch (err) {
          await adapter.close().catch(() => {});
          throw err;
        }
      }

      const url = resolveLibsqlUrl();
      const raw = createClient({
        url,
        authToken: process.env.LIBSQL_AUTH_TOKEN?.trim() || undefined,
      });
      if (url.startsWith('file:')) {
        await raw.execute('PRAGMA journal_mode = WAL');
        await raw.execute('PRAGMA busy_timeout = 5000');
      }
      await raw.execute('PRAGMA foreign_keys = ON');
      const adapter = createLibsqlAdapter(raw);
      await adapter.batch(buildSchemaStatements('sqlite'), 'write');
      await seedIfNeeded(adapter);
      adapterInstance = adapter;
      return adapter;
    })().catch((err) => {
      initPromise = null;
      throw err;
    });
  }
  return initPromise;
}

export async function reseedForce(): Promise<{ restaurants: number; dishes: number; dialect: string }> {
  const db = await getDb();
  await db.execute({ sql: `DELETE FROM seed_meta WHERE key = 'dataset_version'`, args: [] });
  await seedIfNeeded(db);
  const rc = await db.execute('SELECT COUNT(*) as c FROM restaurants');
  const dc = await db.execute('SELECT COUNT(*) as c FROM dishes');
  return {
    restaurants: Number(rc.rows[0].c),
    dishes: Number(dc.rows[0].c),
    dialect: db.dialect,
  };
}
