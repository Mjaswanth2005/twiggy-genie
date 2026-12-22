import { createClient, type Client, type InStatement } from '@libsql/client';
import fs from 'node:fs';
import path from 'node:path';

const SEED_VERSION = 'twiggy_genie_v1_2026';

let clientInstance: Client | null = null;
let initPromise: Promise<Client> | null = null;

function resolveDbUrl(): string {
  if (process.env.LIBSQL_URL && process.env.LIBSQL_URL.trim()) {
    return process.env.LIBSQL_URL.trim();
  }
  const dbDir = path.join(process.cwd(), 'data');
  if (!fs.existsSync(dbDir)) {
    fs.mkdirSync(dbDir, { recursive: true });
  }
  const dbPath = path.join(dbDir, 'twiggy.db').replace(/\\/g, '/');
  return `file:${dbPath}`;
}

export function getRawClient(): Client {
  if (!clientInstance) {
    const url = resolveDbUrl();
    const authToken = process.env.LIBSQL_AUTH_TOKEN?.trim() || undefined;
    clientInstance = createClient({ url, authToken });
  }
  return clientInstance;
}

/**
 * Reset DB client (used by isolated test runs when changing LIBSQL_URL).
 */
export function resetDbClientForTests() {
  if (clientInstance) {
    clientInstance.close();
  }
  clientInstance = null;
  initPromise = null;
}

const SCHEMA_STATEMENTS: string[] = [
  `CREATE TABLE IF NOT EXISTS seed_meta (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    updated_at INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    email TEXT UNIQUE NOT NULL,
    password_hash TEXT,
    name TEXT NOT NULL,
    city TEXT NOT NULL,
    address_line TEXT NOT NULL,
    lat REAL NOT NULL,
    lng REAL NOT NULL,
    diet TEXT NOT NULL CHECK (diet IN ('veg','jain','eggetarian','nonveg')),
    allergens_json TEXT NOT NULL DEFAULT '[]',
    default_budget INTEGER NOT NULL DEFAULT 500 CHECK (default_budget >= 0),
    is_eval INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL,
    revoked_at INTEGER,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  )`,
  `CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id)`,
  `CREATE TABLE IF NOT EXISTS restaurants (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    city TEXT NOT NULL,
    cuisine TEXT NOT NULL,
    description_raw TEXT NOT NULL,
    lat REAL NOT NULL,
    lng REAL NOT NULL,
    rating REAL NOT NULL,
    open_hours TEXT NOT NULL,
    is_open INTEGER NOT NULL,
    price_band INTEGER NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_restaurants_city ON restaurants(city)`,
  `CREATE INDEX IF NOT EXISTS idx_restaurants_cuisine ON restaurants(cuisine)`,
  `CREATE TABLE IF NOT EXISTS dishes (
    id TEXT PRIMARY KEY,
    restaurant_id TEXT NOT NULL,
    name TEXT NOT NULL,
    veg_type TEXT NOT NULL CHECK (veg_type IN ('veg','egg','nonveg')),
    jain_friendly INTEGER NOT NULL DEFAULT 0,
    spice_level INTEGER NOT NULL,
    allergens_json TEXT NOT NULL DEFAULT '[]',
    price INTEGER NOT NULL CHECK (price >= 0),
    prep_minutes INTEGER NOT NULL,
    rating REAL NOT NULL,
    FOREIGN KEY (restaurant_id) REFERENCES restaurants(id) ON DELETE CASCADE
  )`,
  `CREATE INDEX IF NOT EXISTS idx_dishes_restaurant ON dishes(restaurant_id)`,
  `CREATE INDEX IF NOT EXISTS idx_dishes_veg ON dishes(veg_type, jain_friendly)`,
  `CREATE TABLE IF NOT EXISTS carts (
    user_id TEXT PRIMARY KEY,
    restaurant_id TEXT,
    version INTEGER NOT NULL DEFAULT 1,
    updated_at INTEGER NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (restaurant_id) REFERENCES restaurants(id) ON DELETE SET NULL
  )`,
  `CREATE TABLE IF NOT EXISTS cart_items (
    user_id TEXT NOT NULL,
    dish_id TEXT NOT NULL,
    quantity INTEGER NOT NULL CHECK (quantity > 0),
    PRIMARY KEY (user_id, dish_id),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (dish_id) REFERENCES dishes(id) ON DELETE CASCADE
  )`,
  `CREATE TABLE IF NOT EXISTS order_confirmations (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    restaurant_id TEXT NOT NULL,
    cart_version INTEGER NOT NULL,
    cart_hash TEXT NOT NULL,
    subtotal INTEGER NOT NULL,
    delivery_fee INTEGER NOT NULL,
    gst INTEGER NOT NULL,
    total INTEGER NOT NULL,
    eta_minutes INTEGER NOT NULL,
    requires_high_value_confirm INTEGER NOT NULL DEFAULT 0,
    high_value_challenged_at INTEGER,
    high_value_token TEXT,
    expires_at INTEGER NOT NULL,
    used_at INTEGER,
    created_at INTEGER NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (restaurant_id) REFERENCES restaurants(id)
  )`,
  `CREATE INDEX IF NOT EXISTS idx_confirmations_user ON order_confirmations(user_id)`,
  `CREATE TABLE IF NOT EXISTS orders (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    restaurant_id TEXT NOT NULL,
    confirmation_id TEXT UNIQUE NOT NULL,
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
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (restaurant_id) REFERENCES restaurants(id),
    FOREIGN KEY (confirmation_id) REFERENCES order_confirmations(id)
  )`,
  `CREATE INDEX IF NOT EXISTS idx_orders_user ON orders(user_id, created_at DESC)`,
  `CREATE TABLE IF NOT EXISTS order_items (
    id TEXT PRIMARY KEY,
    order_id TEXT NOT NULL,
    dish_id TEXT NOT NULL,
    dish_name TEXT NOT NULL,
    veg_type TEXT NOT NULL,
    quantity INTEGER NOT NULL,
    unit_price INTEGER NOT NULL,
    line_total INTEGER NOT NULL,
    FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE
  )`,
  `CREATE INDEX IF NOT EXISTS idx_order_items_order ON order_items(order_id)`,
  `CREATE TABLE IF NOT EXISTS order_events (
    id TEXT PRIMARY KEY,
    order_id TEXT NOT NULL,
    status TEXT NOT NULL,
    message TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    UNIQUE (order_id, status),
    FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE
  )`,
  `CREATE TABLE IF NOT EXISTS chat_sessions (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    pending_confirmation_id TEXT,
    high_value_warned_confirmation_id TEXT,
    last_intent_state_json TEXT,
    updated_at INTEGER NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  )`,
  `CREATE INDEX IF NOT EXISTS idx_chat_sessions_user ON chat_sessions(user_id, updated_at DESC)`,
  `CREATE TABLE IF NOT EXISTS chat_messages (
    id TEXT PRIMARY KEY,
    session_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('user','assistant')),
    content TEXT NOT NULL,
    tool_trace_json TEXT,
    created_at INTEGER NOT NULL,
    FOREIGN KEY (session_id) REFERENCES chat_sessions(id) ON DELETE CASCADE,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  )`,
  `CREATE INDEX IF NOT EXISTS idx_chat_messages_session ON chat_messages(session_id, created_at ASC)`,
];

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

async function seedIfNeeded(client: Client) {
  const existing = await client.execute({
    sql: `SELECT value FROM seed_meta WHERE key = 'dataset_version'`,
    args: [],
  });
  if (existing.rows.length > 0 && existing.rows[0].value === SEED_VERSION) {
    return;
  }

  const seedDir = path.join(process.cwd(), 'data', 'seed');
  const restaurantsRaw = fs.readFileSync(path.join(seedDir, 'restaurants.json'), 'utf8');
  const dishesRaw = fs.readFileSync(path.join(seedDir, 'dishes.json'), 'utf8');
  const restaurants: SeedRestaurant[] = JSON.parse(restaurantsRaw);
  const dishes: SeedDish[] = JSON.parse(dishesRaw);

  const tx = await client.transaction('write');
  try {
    const checkAgain = await tx.execute({
      sql: `SELECT value FROM seed_meta WHERE key = 'dataset_version'`,
      args: [],
    });
    if (checkAgain.rows.length > 0 && checkAgain.rows[0].value === SEED_VERSION) {
      await tx.commit();
      return;
    }

    const rStmts: InStatement[] = restaurants.map((r) => ({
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
    }));
    await tx.batch(rStmts);

    // Chunk dishes into batches of 250 for reliable SQLite execution
    const CHUNK = 250;
    for (let i = 0; i < dishes.length; i += CHUNK) {
      const slice = dishes.slice(i, i + CHUNK);
      const dStmts: InStatement[] = slice.map((d) => ({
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
      }));
      await tx.batch(dStmts);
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

export async function getDb(): Promise<Client> {
  if (!initPromise) {
    initPromise = (async () => {
      const client = getRawClient();
      const url = resolveDbUrl();
      if (url.startsWith('file:')) {
        await client.execute('PRAGMA journal_mode = WAL');
        await client.execute('PRAGMA busy_timeout = 5000');
      }
      await client.execute('PRAGMA foreign_keys = ON');
      await client.batch(SCHEMA_STATEMENTS, 'write');
      await seedIfNeeded(client);
      return client;
    })().catch((err) => {
      initPromise = null;
      throw err;
    });
  }
  return initPromise;
}

export async function reseedForce(): Promise<{ restaurants: number; dishes: number }> {
  const db = await getDb();
  await db.execute({ sql: `DELETE FROM seed_meta WHERE key = 'dataset_version'`, args: [] });
  await seedIfNeeded(db);
  const rc = await db.execute('SELECT COUNT(*) as c FROM restaurants');
  const dc = await db.execute('SELECT COUNT(*) as c FROM dishes');
  return {
    restaurants: Number(rc.rows[0].c),
    dishes: Number(dc.rows[0].c),
  };
}
