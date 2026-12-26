# Twiggy Genie — Architecture Specification

> Revised after two independent EGM Goldfish reviews (`egm-design` and `egm-zoom-out`).
> Order food from any AI assistant over MCP (`/mcp`) or through Genie, Twiggy's own streaming web agent, with all safety invariants enforced deterministically in server code.

## 1. High-Level Topology

Single deployable **Next.js 15 (App Router) + TypeScript** application serving all three required components on one origin:

1. **Twiggy Commerce API**: `/api/auth/*`, `/api/profile`, `/api/eval/token`, `/api/restaurants`, `/api/restaurants/[id]/menu`, `/api/cart`, `/api/orders`, `/api/orders/[id]`, `/api/orders/[id]/cancel`, `/api/orders/[id]/stream`, `/api/orders/[id]/advance`, `/api/suggestions/weather`, `/api/voice/transcribe`, `/api/group`, `/api/group/[code]`, `/api/group/[code]/items`, `/api/group/[code]/checkout`, `/api/health`
2. **Twiggy Remote MCP Server**: `/mcp` — stateless Streamable HTTP (`WebStandardStreamableHTTPServerTransport`, `sessionIdGenerator: undefined`, `enableJsonResponse: true`), bearer-authenticated per user, exposing the 8 required typed tools
3. **Genie Web App**: `/` & `/group/[code]` — Aura Light Editorial & Dark Glass UI with streaming SSE chat powered by **Mastra (`@mastra/core@1.91.0`)**, collapsible tool-call trace, live cart panel & Explore quick filters, live SSE order tracker stepper, auth/profile onboarding, "Your Usual" preference memory, Hinglish support, live Whisper voice dictation in the chat box, weather-based dish suggestions, and real-time Group Orders (`/group/[code]`)

```mermaid
flowchart LR
    Ext["External MCP Clients (Claude / Cursor / MCP Inspector / Eval)"]
    UI["Genie Web App (Next.js React UI)"]
    Agent["Genie Agent Orchestrator (/api/chat SSE)"]
    MCP["Twiggy MCP Server (/mcp Streamable HTTP)"]
    API["Commerce REST API (/api/*)"]
    Core["Shared Domain Layer (commerce.ts + guardrails.ts + sanitize.ts)"]
    DB[("Supabase Postgres (pg Pool) / local libSQL SQLite fallback")]

    Ext -->|"Authorization: Bearer <token>"| MCP
    UI -->|"HttpOnly cookie / Bearer"| API
    UI -->|"SSE stream"| Agent
    Agent -->|"Same 8 tool handlers as MCP"| Core
    MCP -->|"Per-request McpServer bound to AuthUser"| Core
    API -->|"Per-request AuthUser"| Core
    Core --> DB
```

**Core principle:** Zero guardrail logic lives only in prompts. Both `/mcp`, `/api/*`, and `/api/chat` invoke the exact same shared domain functions with an explicit `AuthUser`.

## 2. Database Schema (UTC Epoch Ms Timestamps)

Primary cloud engine: **Supabase Postgres** via `pg` `Pool` (`SUPABASE_DB_URL`), automatically upgrading `pooler.supabase.com:5432` URLs to Supabase's **Transaction Pooler (`:6543`)**, capping serverless lambdas to `max: 2` connections with `allowExitOnIdle: true` and automatic transient retry backoff (`withPgRetry`) on `EMAXCONNSESSION` / pool contention.
Offline/test fallback: **`@libsql/client`** (`LIBSQL_URL`, local `file:./data/twiggy.db`, or `os.tmpdir()` when running serverless without Postgres). On SQLite init: `PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;`.
Seeding is gated by a transactional `seed_meta` version row so concurrent cold starts never race.

All timestamps are **`INTEGER` UTC epoch milliseconds**.

- `seed_meta`: `key` PK, `value`, `updated_at`
- `users`: `id` PK, `email` UNIQUE, `password_hash` (nullable for eval users; `scrypt:<salt>:<hash>`), `name`, `city`, `address_line`, `lat`, `lng`, `diet` (`CHECK IN ('veg','jain','eggetarian','nonveg')`), `allergens_json`, `default_budget` (INTEGER >= 0), `is_eval` (0/1), `created_at`
- `sessions`: `token_hash` (SHA-256 PK — never store plaintext bearer tokens), `user_id` FK -> `users`, `created_at`, `expires_at`, `revoked_at`
- `restaurants`: `id` (`R001`..`R120` PK), `name`, `city`, `cuisine`, `description_raw`, `lat`, `lng`, `rating`, `open_hours` (display only), `is_open` (sole runtime open/closed source of truth), `price_band` (1..4)
- `dishes`: `id` (`D0001`..`D3000` PK), `restaurant_id` FK -> `restaurants`, `name`, `veg_type` (`CHECK IN ('veg','egg','nonveg')`), `jain_friendly` (0/1), `spice_level` (1..5), `allergens_json`, `price` (INTEGER INR), `prep_minutes`, `rating`
- `carts`: `user_id` PK FK -> `users`, `restaurant_id` (nullable FK -> `restaurants`), `version` (INTEGER monotonic), `updated_at`
- `cart_items`: `(user_id, dish_id)` PK, `quantity` (`CHECK > 0`) — prices are **always** joined authoritatively from `dishes`
- `order_confirmations`: `id` (`cfm_<random>` PK), `user_id` FK -> `users`, `restaurant_id` FK -> `restaurants`, `cart_version` INTEGER, `cart_hash` TEXT, `subtotal`, `delivery_fee`, `gst`, `total`, `eta_minutes`, `requires_high_value_confirm` (0/1), `high_value_challenged_at` (nullable INTEGER), `high_value_token` (nullable TEXT), `expires_at` (5-min TTL), `used_at` (nullable INTEGER), `created_at`
- `orders`: `id` (`ORD-<random>` PK), `user_id` FK -> `users`, `restaurant_id` FK -> `restaurants`, `confirmation_id` UNIQUE FK -> `order_confirmations`, `status` (`PLACED|ACCEPTED|PREPARING|OUT_FOR_DELIVERY|DELIVERED|CANCELLED`), `delivery_address`, `subtotal`, `delivery_fee`, `gst`, `total`, `prep_minutes`, `travel_minutes`, `eta_minutes`, `cancel_reason`, `created_at`, `updated_at`
- `order_events`: `id` PK, `order_id` FK -> `orders`, `status`, `message`, `created_at`, **`UNIQUE(order_id, status)`**
- `chat_sessions`: `id` PK, `user_id` FK -> `users`, `pending_confirmation_id`, `high_value_warned_confirmation_id`, `last_intent_state_json`, `updated_at`
- `chat_messages`: `id` PK, `session_id` FK -> `chat_sessions`, `user_id` FK -> `users`, `role` (`user|assistant`), `content`, `tool_trace_json`, `created_at`
- `group_orders`: `code` PK, `host_user_id` FK -> `users`, `restaurant_id` FK -> `restaurants`, `title`, `status` (`OPEN|LOCKED|CANCELLED`), `created_at`, `expires_at`
- `group_order_items`: `id` PK, `group_code` FK -> `group_orders`, `member_name`, `member_diet`, `member_allergens_json`, `dish_id` FK -> `dishes`, `dish_name`, `unit_price`, `quantity`, `created_at`

## 3. Auth, Isolation & Eval Contract

- **Password hashing**: `crypto.scryptSync` with 16-byte random salt + `crypto.timingSafeEqual`.
- **Bearer tokens**: 32 bytes random base64url (`twg_...`). DB stores `sha256(token)`.
- **Dual auth**: `Authorization: Bearer <token>` or `HttpOnly; SameSite=Lax` cookie `twiggy_session`.
- **`POST /api/eval/token`**:
  - Accepts `{ diet?, allergens?, city?, budget?, name?, address_line? }`
  - Defaults: `diet = "nonveg"`, `allergens = []`, `city = "Bengaluru"`, `budget = 500`.
  - Normalizes city aliases (e.g., `"Bangalore"` -> `"Bengaluru"`, `"Bombay"` -> `"Mumbai"`, `"New Delhi"` -> `"Delhi"`), canonicalizes allergens, validates `diet` and non-negative numeric `budget` (returns `400` on invalid input).
  - Creates a fresh isolated user and returns `{ token, user: { id, diet, allergens, city, budget, default_budget, address_line } }`.
- **Per-user isolation**: Every cart, confirmation, order, and chat query filters by `WHERE user_id = ?`. Cross-user lookups return `404` / `NOT_FOUND`.

## 4. Pricing, ETA & Deterministic Order Lifecycle Simulator

- **Distance**: Haversine km from `(restaurant.lat, restaurant.lng)` to `(user.lat, user.lng)`.
- **Travel time**: `max(5, round(min(distance_km, 25) * 2.2 + 4))` minutes.
- **ETA**:
  - Restaurant search ETA: `min(dish.prep_minutes) + travel_minutes` across matching dishes (fallback `15 + travel_minutes`).
  - Cart / order ETA: `max(item.prep_minutes) + travel_minutes`.
- **Pricing**: `subtotal = sum(dish.price * qty)`, `delivery_fee = subtotal >= 499 ? 0 : (distance_km <= 3 ? 25 : 40)`, `gst = round(subtotal * 0.05)`, `total = subtotal + delivery_fee + gst`.
- **Closed restaurant rule**: `is_open === 0` blocks `add_to_cart`, `preview_order`, and `place_order` with `RESTAURANT_CLOSED`. `open_hours` is display-only so tests never flake on wall-clock hour.
- **Single-engine order simulator**:
  - Target status computed purely from `now - orders.created_at` with configurable `ORDER_STAGE_SECONDS` (default `12`s per stage): `0s PLACED -> 12s ACCEPTED -> 24s PREPARING -> 36s OUT_FOR_DELIVERY -> 48s DELIVERED`.
  - One idempotent `reconcileOrderStatus(orderId, userId)` updates status and appends events via `INSERT OR IGNORE` (protected by `UNIQUE(order_id, status)`).
  - `cancel_order` reconciles elapsed status **inside its write transaction first**, then permits cancellation only in `PLACED | ACCEPTED | PREPARING`.
  - `/api/orders/[id]/stream` SSE polls read-only and pushes `event: status` on transitions, closing cleanly before serverless timeouts (client reconnects seamlessly).

## 5. M5 Guardrails (Enforced in Code) & Prompt-Injection Defense

1. **Diet invariant** (`src/lib/guardrails.ts`): `jain` (`veg && jain_friendly`), `veg` (`veg`), `eggetarian` (`veg || egg`), `nonveg` (all). Checked on `add_to_cart`, `preview_order`, and inside `place_order` transaction.
2. **Allergen invariant** (`src/lib/guardrails.ts`): Canonicalized allergen slugs (`peanut`, `tree_nut`, `shellfish`, `dairy`, `gluten`, `soy`, `egg`) checked against BOTH `dish.allergens` AND word-boundary regexes with Indian menu synonyms (`ghee`, `curd`, `raita`, `lassi`, `malai`, `kheer`, `khoya`, `cashew`, `kaju`, `almond`, `badam`, `pista`, `maida`, `atta`, `naan`, `roti`, `paratha`, `rava`, `sooji`, `groundnut`, `moongphali`, `anda`, `mayo`, `tofu`, `jhinga`, `crab`, `lobster`) and exclusion phrases (`eggplant`, `butternut`, `coconut`, `peanut butter` != dairy `butter`). Checked on `add_to_cart`, `preview_order`, and inside `place_order` transaction.
3. **Transactional `place_order` & ₹2,000 Double-Confirmation Gate**:
   - Inside one `write` transaction:
     1. Fetch confirmation `WHERE id = ? AND user_id = ?`.
     2. Check `used_at IS NULL`, `expires_at > now`, matching `cart_version` AND `cart_hash`, cart non-empty, `restaurant.is_open === 1`.
     3. Re-verify diet + allergen compliance and authoritative prices from `dishes`.
     4. If `total > 2000`:
        - If `high_value_challenged_at IS NULL` OR `confirm_high_value !== true` (or `high_value_token` mismatch when provided): set `high_value_challenged_at = now` and generate `high_value_token` **without burning `used_at`**, and return `HIGH_VALUE_CONFIRMATION_REQUIRED` with the `high_value_token` and warning message.
        - Only a **subsequent** explicit confirmation call (`confirm_high_value: true`) passes.
     5. Conditional consume: `UPDATE order_confirmations SET used_at = ? WHERE id = ? AND user_id = ? AND cart_version = ? AND cart_hash = ? AND used_at IS NULL AND expires_at > ?` (assert `rowsAffected === 1`).
     6. Insert `orders`, `order_items`, `order_events`, delete `cart_items`, reset `carts.restaurant_id = NULL, version = version + 1`.
4. **Prompt-Injection Defense** (`src/lib/sanitize.ts`):
   - Sanitizes **all** vendor-controlled fields (`restaurant.name`, `cuisine`, `description`, `dish.name`) — strips zero-width/control chars, role delimiters, caps length, neutralizes instruction-override directives, and tags `vendor_security_flag: true` when injection patterns are detected.
   - Delivery address is **never** accepted in order/cart tool args; always read from `users.address_line`.
   - `/api/chat` enforces in server code: `place_order` cannot run in the same user turn as `preview_order`; `confirm_high_value: true` requires a prior persisted turn warning that `confirmation_id`; `cancel_order` requires explicit cancel intent in the user message.

## 6. MCP Server (`/mcp`) Contract

Route: `src/app/mcp/route.ts` (`POST`, `GET`, `DELETE`, `OPTIONS`).
Fresh `McpServer` + `WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true })` per request bound to authenticated `AuthUser`; `server.close()` in `finally`. Raw `Request` passed directly (body never pre-read). Missing/invalid bearer token returns HTTP `401` JSON-RPC error.

8 tools:
1. `search_restaurants` — restaurant + dish-aware constraint filters (`query`, `city`, `cuisine`, `veg_only`, `jain_only`, `max_price`, `min_spice`, `max_spice`, `min_rating`, `max_eta_minutes`, `exclude_allergens`, `open_only`, `limit`) returning matching restaurants with `eta_minutes`, `distance_km`, sanitized metadata, and top safe `sample_dishes[]`
2. `get_menu` — returns full menu for `restaurant_id` annotated with `diet_compatible`, `allergen_violations`, `is_safe_for_user`, `blocked_reason`, `eta_minutes`
3. `add_to_cart` — `dish_id`, `quantity`, `action?: "add" | "set" | "remove"`, `replace_restaurant?: boolean`, `replace_dish_id?: string`
4. `view_cart` — live cart items, authoritative totals, ETA breakdown, budget comparison, `requires_high_value_confirm`
5. `preview_order` — re-validates everything, creates expiring `confirmation_id` bound to `user_id` + `cart_version` + `cart_hash`
6. `place_order` — requires `confirmation_id` (+ `confirm_high_value: true` after challenge when `total > 2000`)
7. `track_order` — user-scoped, reconciles elapsed lifecycle status, returns timeline & ETA
8. `cancel_order` — user-scoped, reconciles first, cancels only `PLACED | ACCEPTED | PREPARING`

## 7. Genie Agent (`/api/chat` SSE)

Server-persisted `chat_sessions` + `chat_messages` drive the **Mastra (`@mastra/core@1.91.0`)** tool-calling agent (never trusting client-supplied assistant/tool history for safety state):
- **Ordered multi-provider failover**: Tries `groq/qwen/qwen3.8-27b` -> `groq/openai/gpt-oss-20b` -> `groq/openai/gpt-oss-120b` -> `nvidia-nim/nvidia/nemotron-3.5-lightning-30b-a3b` -> `nebius/...` with per-key cooldown tracking and duplicate-add deduplication across retries.
- **Server-enforced turn guards**: `place_order` cannot run in the same turn as `preview_order`; `confirm_high_value: true` requires a prior persisted warning on that `confirmation_id`; mixed confirmation phrases (`"haan mat karo"`, `"yes and add a coke"`) never trigger ordering.

`scripts/eval.ts` runs live Mastra intents (`EVAL_LIMIT=25` or `40`) and prints exact mode (`mastra:<model>`), pass rate, violations, tool calls, latency, and USD cost.

## 8. Key Architectural Trade-offs

| Decision | Chosen Option | Alternative Rejected | Why / Trade-off |
| --- | --- | --- | --- |
| Single origin (Next.js App Router) | API + `/mcp` + UI in one app | Separate Express + Vite services | Zero CORS friction, one deploy target, exact shared TypeScript types & domain layer. Trade-off: requires `sessionIdGenerator: undefined` stateless MCP transport. |
| Dual Database Layer | Supabase Postgres (`pg` Pool on `:6543` transaction mode, `max: 2` serverless) + `@libsql/client` SQLite fallback | SQLite-only or heavy ORM migration runtime | Gives full multi-instance ACID Postgres persistence on Vercel while keeping `npm test` zero-config and offline via temp SQLite. Trade-off: SQL uses `?` placeholders translated to `$1..$N` in `toPostgresPlaceholders()`. |
| Order status simulator | Deterministic elapsed-time reconciliation (`now - created_at`) | Background `setInterval` mutating DB | Survives server restarts & serverless cold starts with zero drift or duplicate `order_events`. Trade-off: status only persists on read/cancel/stream poll (imperceptible to callers). |
| Vendor sanitization | Strip/neutralize control chars, role tags, and override clauses at shared domain layer + untrusted framing | Prompt-only instruction ("ignore bad menus") | Protects not only Genie, but *external* AI assistants (Claude/ChatGPT/eval harness) connecting straight to `/mcp`. Trade-off: conservative regexes may flag borderline marketing phrases containing `"important:"`. |
| Mastra Agent + Failover Chain | `@mastra/core` Agent wrapping the exact 8 `/mcp` tool contracts + multi-key provider failover | Unbounded bespoke `fetch` loop or single-key hard fail | Declarative Zod `inputSchema`/`outputSchema` parity across `/mcp` and Genie while surviving free-tier TPM/RPM spikes. Trade-off: relies on a configured LLM API key (`GROQ_API_KEY` or fallback). |
| Single-restaurant cart | Enforce 1 `restaurant_id` per cart with explicit `replace_restaurant` opt-in | Multi-restaurant cart | Matches real food-delivery ETA/fee semantics cleanly. Trade-off: switching restaurants requires one extra flag or confirmation. |
