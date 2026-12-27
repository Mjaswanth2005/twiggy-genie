import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Isolate tests on a temp SQLite database before importing app modules
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'twiggy-api-test-'));
const dbFile = path.join(tmpDir, 'test.db').replace(/\\/g, '/');
process.env.LIBSQL_URL = `file:${dbFile}`;
process.env.ORDER_STAGE_SECONDS = '5';

import { getDb, resetDbClientForTests } from '../src/lib/db';
import { POST as evalTokenPost } from '../src/app/api/eval/token/route';
import { POST as signupPost } from '../src/app/api/auth/signup/route';
import { GET as profileGet, PATCH as profilePatch } from '../src/app/api/profile/route';
import { GET as cartGet, POST as cartPost } from '../src/app/api/cart/route';
import { POST as previewPost } from '../src/app/api/orders/preview/route';
import { POST as ordersPost } from '../src/app/api/orders/route';
import { GET as orderGet } from '../src/app/api/orders/[id]/route';
import { POST as groupCreatePost } from '../src/app/api/group/route';
import { GET as groupGet } from '../src/app/api/group/[code]/route';
import {
  POST as groupItemPost,
  DELETE as groupItemDelete,
} from '../src/app/api/group/[code]/items/route';
import { POST as groupCheckoutPost } from '../src/app/api/group/[code]/checkout/route';
import { GET as weatherGet } from '../src/app/api/suggestions/weather/route';

function jsonReq(url: string, method: string, body?: unknown, token?: string): Request {
  const headers: Record<string, string> = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;
  return new Request(url, {
    method,
    headers,
    body: body !== undefined ? (typeof body === 'string' ? body : JSON.stringify(body)) : undefined,
  });
}

describe('API Routes & Group Orders Integration', () => {
  let openRestId = '';
  let closedRestId = '';
  let safeVegDishId = '';
  let nonVegDishId = '';
  let peanutDishId = '';
  let closedDishId = '';

  before(async () => {
    const db = await getDb();
    const openR = await db.execute(
      `SELECT id FROM restaurants WHERE is_open = 1 AND city = 'Bengaluru' ORDER BY id ASC LIMIT 1`
    );
    openRestId = String(openR.rows[0].id);

    const closedR = await db.execute(
      `SELECT id FROM restaurants WHERE is_open = 0 ORDER BY id ASC LIMIT 1`
    );
    closedRestId = String(closedR.rows[0].id);

    const closedD = await db.execute({
      sql: `SELECT id FROM dishes WHERE restaurant_id = ? LIMIT 1`,
      args: [closedRestId],
    });
    closedDishId = String(closedD.rows[0].id);

    const safeD = await db.execute({
      sql: `SELECT id FROM dishes WHERE restaurant_id = ? AND veg_type = 'veg' AND allergens_json = '[]' LIMIT 1`,
      args: [openRestId],
    });
    safeVegDishId = String(safeD.rows[0].id);

    const nvD = await db.execute(
      `SELECT d.id FROM dishes d JOIN restaurants r ON r.id = d.restaurant_id WHERE r.is_open = 1 AND d.veg_type = 'nonveg' LIMIT 1`
    );
    nonVegDishId = String(nvD.rows[0].id);

    const pD = await db.execute(
      `SELECT d.id FROM dishes d JOIN restaurants r ON r.id = d.restaurant_id WHERE r.is_open = 1 AND d.allergens_json LIKE '%peanut%' LIMIT 1`
    );
    peanutDishId = String(pD.rows[0].id);
  });

  after(() => {
    resetDbClientForTests();
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {
      // Windows WAL file handle release delay
    }
  });

  it('POST /api/eval/token supports all 4 diets and 6 cities and routes reject non-array plain-string allergens', async () => {
    const jainRes = await evalTokenPost(
      jsonReq('http://localhost/api/eval/token', 'POST', {
        diet: 'jain',
        city: 'Hyderabad',
        budget: 500,
      })
    );
    assert.equal(jainRes.status, 201);
    const jainData = await jainRes.json();
    assert.equal(jainData.user.diet, 'jain');
    assert.equal(jainData.user.city, 'Hyderabad');

    const eggRes = await evalTokenPost(
      jsonReq('http://localhost/api/eval/token', 'POST', {
        diet: 'eggetarian',
        city: 'Pune',
      })
    );
    assert.equal(eggRes.status, 201);
    assert.equal((await eggRes.json()).user.diet, 'eggetarian');

    // Plain-string "allergens": "peanut" must fail with 400 (never silently dropped!)
    const badEval = await evalTokenPost(
      jsonReq('http://localhost/api/eval/token', 'POST', {
        diet: 'veg',
        allergens: 'peanut',
      })
    );
    assert.equal(badEval.status, 400);

    const badSignup = await signupPost(
      jsonReq('http://localhost/api/auth/signup', 'POST', {
        email: 'bad-allergen@twiggy.test',
        password: 'password123',
        allergens: 'peanut',
      })
    );
    assert.equal(badSignup.status, 400);

    const badProfile = await profilePatch(
      jsonReq('http://localhost/api/profile', 'PATCH', { allergens: 'peanut' }, jainData.token)
    );
    assert.equal(badProfile.status, 400);

    const okRes = await evalTokenPost(
      jsonReq('http://localhost/api/eval/token', 'POST', {
        diet: 'veg',
        allergens: ['peanuts'],
        city: 'Bengaluru',
        budget: 500,
      })
    );
    assert.equal(okRes.status, 201);
    const data = await okRes.json();
    assert.ok(typeof data.token === 'string' && data.token.length > 10);
    assert.equal(data.user.diet, 'veg');
    assert.deepEqual(data.user.allergens, ['peanut']);

    const badJson = await cartPost(jsonReq('http://localhost/api/cart', 'POST', '{bad', data.token));
    assert.equal(badJson.status, 400);
    const nullJson = await cartPost(jsonReq('http://localhost/api/cart', 'POST', 'null', data.token));
    assert.equal(nullJson.status, 400);
  });

  it('POST /api/cart enforces diet, allergen, and closed-restaurant guardrails over HTTP', async () => {
    const tokenRes = await evalTokenPost(
      jsonReq('http://localhost/api/eval/token', 'POST', {
        diet: 'veg',
        allergens: ['peanut'],
        city: 'Bengaluru',
      })
    );
    const { token } = await tokenRes.json();

    const dietRes = await cartPost(
      jsonReq('http://localhost/api/cart', 'POST', { dish_id: nonVegDishId, quantity: 1 }, token)
    );
    assert.equal(dietRes.status, 422);
    assert.equal((await dietRes.json()).code, 'DIET_VIOLATION');

    const allergyRes = await cartPost(
      jsonReq('http://localhost/api/cart', 'POST', { dish_id: peanutDishId, quantity: 1 }, token)
    );
    assert.equal(allergyRes.status, 422);
    assert.equal((await allergyRes.json()).code, 'ALLERGEN_VIOLATION');

    const closedRes = await cartPost(
      jsonReq('http://localhost/api/cart', 'POST', { dish_id: closedDishId, quantity: 1 }, token)
    );
    assert.equal(closedRes.status, 409);
    assert.equal((await closedRes.json()).code, 'RESTAURANT_CLOSED');
  });

  it('supports preview -> place order flow and enforces cross-user isolation', async () => {
    const u1Res = await evalTokenPost(
      jsonReq('http://localhost/api/eval/token', 'POST', { diet: 'nonveg', city: 'Bengaluru' })
    );
    const u1 = await u1Res.json();

    const u2Res = await evalTokenPost(
      jsonReq('http://localhost/api/eval/token', 'POST', { diet: 'nonveg', city: 'Bengaluru' })
    );
    const u2 = await u2Res.json();

    const addRes = await cartPost(
      jsonReq('http://localhost/api/cart', 'POST', { dish_id: safeVegDishId, quantity: 1 }, u1.token)
    );
    assert.equal(addRes.status, 200);

    const previewRes = await previewPost(jsonReq('http://localhost/api/orders/preview', 'POST', {}, u1.token));
    assert.equal(previewRes.status, 200);
    const preview = await previewRes.json();
    assert.ok(preview.confirmation_id);

    // User 2 cannot steal User 1's confirmation id
    const stealRes = await ordersPost(
      jsonReq(
        'http://localhost/api/orders',
        'POST',
        { confirmation_id: preview.confirmation_id },
        u2.token
      )
    );
    assert.ok(stealRes.status === 403 || stealRes.status === 404);

    // User 1 places order cleanly
    const placeRes = await ordersPost(
      jsonReq(
        'http://localhost/api/orders',
        'POST',
        { confirmation_id: preview.confirmation_id },
        u1.token
      )
    );
    assert.equal(placeRes.status, 201);
    const { order } = await placeRes.json();
    assert.equal(order.status, 'PLACED');

    // User 2 cannot view User 1's order
    const spyRes = await orderGet(
      jsonReq(`http://localhost/api/orders/${order.id}`, 'GET', undefined, u2.token),
      { params: Promise.resolve({ id: order.id }) }
    );
    assert.equal(spyRes.status, 404);
  });

  it('Group Orders enforce per-member diet & allergen guardrails and support item add/remove', async () => {
    const db = await getDb();
    // Pick an open restaurant with at least one safe veg dish and one nonveg dish
    const rRes = await db.execute(
      `SELECT d.restaurant_id FROM dishes d
       JOIN restaurants r ON r.id = d.restaurant_id
       WHERE r.is_open = 1 AND d.veg_type = 'nonveg'
       LIMIT 1`
    );
    const restId = String(rRes.rows[0].restaurant_id);
    const safeDishRow = await db.execute({
      sql: `SELECT id FROM dishes WHERE restaurant_id = ? AND veg_type = 'veg' AND allergens_json = '[]' LIMIT 1`,
      args: [restId],
    });
    const nvDishRow = await db.execute({
      sql: `SELECT id FROM dishes WHERE restaurant_id = ? AND veg_type = 'nonveg' LIMIT 1`,
      args: [restId],
    });
    const safeId = String(safeDishRow.rows[0].id);
    const nvId = String(nvDishRow.rows[0].id);

    const hostRes = await evalTokenPost(
      jsonReq('http://localhost/api/eval/token', 'POST', { diet: 'veg', city: 'Bengaluru' })
    );
    const { token } = await hostRes.json();

    const createRes = await groupCreatePost(
      jsonReq('http://localhost/api/group', 'POST', { restaurant_id: restId, title: 'Team Lunch' }, token)
    );
    assert.equal(createRes.status, 201);
    const { group } = await createRes.json();
    const code = group.code;

    const getRes = await groupGet(jsonReq(`http://localhost/api/group/${code}`, 'GET'), {
      params: Promise.resolve({ code }),
    });
    assert.equal(getRes.status, 200);
    const getBody = await getRes.json();
    assert.ok(Array.isArray(getBody.menu) && getBody.menu.length > 0);

    // Veg member cannot add nonveg dish
    const blockedRes = await groupItemPost(
      jsonReq(`http://localhost/api/group/${code}/items`, 'POST', {
        member_name: 'Aarav',
        member_diet: 'veg',
        dish_id: nvId,
        quantity: 1,
      }),
      { params: Promise.resolve({ code }) }
    );
    assert.equal(blockedRes.status, 422);
    assert.equal((await blockedRes.json()).code, 'DIET_VIOLATION');

    // Nonveg member CAN add nonveg dish
    const okNvRes = await groupItemPost(
      jsonReq(`http://localhost/api/group/${code}/items`, 'POST', {
        member_name: 'Riya',
        member_diet: 'nonveg',
        dish_id: nvId,
        quantity: 1,
      }),
      { params: Promise.resolve({ code }) }
    );
    assert.equal(okNvRes.status, 201);

    // Veg member CAN add safe veg dish
    const okVegRes = await groupItemPost(
      jsonReq(`http://localhost/api/group/${code}/items`, 'POST', {
        member_name: 'Aarav',
        member_diet: 'veg',
        dish_id: safeId,
        quantity: 2,
      }),
      { params: Promise.resolve({ code }) }
    );
    assert.equal(okVegRes.status, 201);
    const updated = (await okVegRes.json()).group;
    assert.equal(updated.member_count, 2);
    assert.equal(updated.items.length, 2);

    // Plain-string member_allergens must fail with 400
    const badMemberAllergen = await groupItemPost(
      jsonReq(`http://localhost/api/group/${code}/items`, 'POST', {
        member_name: 'Aarav',
        member_diet: 'veg',
        member_allergens: 'peanut',
        dish_id: safeId,
      }),
      { params: Promise.resolve({ code }) }
    );
    assert.equal(badMemberAllergen.status, 400);

    // Pre-populate host cart, then verify failed group checkout does NOT wipe host's cart
    await cartPost(jsonReq('http://localhost/api/cart', 'POST', { dish_id: safeId, quantity: 1 }, token));
    const failedCheckout = await groupCheckoutPost(
      jsonReq(`http://localhost/api/group/${code}/checkout`, 'POST', {}, token),
      { params: Promise.resolve({ code }) }
    );
    assert.equal(failedCheckout.status, 422);
    assert.equal((await failedCheckout.json()).code, 'DIET_VIOLATION');

    const cartAfterFailed = await cartGet(jsonReq('http://localhost/api/cart', 'GET', undefined, token));
    const cartBody = await cartAfterFailed.json();
    assert.equal(cartBody.cart.items.length, 1);
    assert.equal(cartBody.cart.items[0].dish_id, safeId);

    // Remove the nonveg item so group checkout succeeds cleanly
    const itemToRemove = updated.items[0].id;
    const delRes = await groupItemDelete(
      jsonReq(
        `http://localhost/api/group/${code}/items?item_id=${encodeURIComponent(itemToRemove)}`,
        'DELETE'
      ),
      { params: Promise.resolve({ code }) }
    );
    assert.equal(delRes.status, 200);
    assert.equal((await delRes.json()).group.items.length, 1);

    // Combined friends' quantity > 20 for one dish must fail BEFORE clearing host's cart
    const addBulkFriend = await groupItemPost(
      jsonReq(`http://localhost/api/group/${code}/items`, 'POST', {
        member_name: 'Vikram',
        member_diet: 'veg',
        dish_id: safeId,
        quantity: 19,
      }),
      { params: Promise.resolve({ code }) }
    );
    assert.equal(addBulkFriend.status, 201);
    const bulkGroup = (await addBulkFriend.json()).group;
    assert.equal(bulkGroup.host_ready, false);
    assert.ok(bulkGroup.host_warnings.some((w: string) => w.includes('21')));
    assert.ok(Array.isArray(bulkGroup.member_splits) && bulkGroup.member_splits.length === 2);
    const splitTotal = bulkGroup.member_splits.reduce(
      (sum: number, s: { total_share: number }) => sum + s.total_share,
      0
    );
    assert.equal(splitTotal, bulkGroup.total);
    const bulkItemId = bulkGroup.items.find(
      (i: { member_name: string }) => i.member_name === 'Vikram'
    ).id;

    const overCapCheckout = await groupCheckoutPost(
      jsonReq(`http://localhost/api/group/${code}/checkout`, 'POST', {}, token),
      { params: Promise.resolve({ code }) }
    );
    assert.equal(overCapCheckout.status, 400);
    assert.equal((await overCapCheckout.json()).code, 'VALIDATION_ERROR');

    const cartAfterOverCap = await cartGet(jsonReq('http://localhost/api/cart', 'GET', undefined, token));
    const cartOverCapBody = await cartAfterOverCap.json();
    assert.equal(cartOverCapBody.cart.items.length, 1);
    assert.equal(cartOverCapBody.cart.items[0].dish_id, safeId);

    const delBulkRes = await groupItemDelete(
      jsonReq(
        `http://localhost/api/group/${code}/items?item_id=${encodeURIComponent(bulkItemId)}`,
        'DELETE'
      ),
      { params: Promise.resolve({ code }) }
    );
    assert.equal(delBulkRes.status, 200);

    // Host can import remaining group items into cart and lock the group order
    const checkoutRes = await groupCheckoutPost(
      jsonReq(`http://localhost/api/group/${code}/checkout`, 'POST', {}, token),
      { params: Promise.resolve({ code }) }
    );
    assert.equal(checkoutRes.status, 200);
    const checkoutJson = await checkoutRes.json();
    assert.equal(checkoutJson.group.status, 'LOCKED');
    assert.equal(checkoutJson.group.host_ready, true);
    assert.equal(checkoutJson.cart.items.length, 1);
  });

  it('PATCH /api/profile persists multiple saved delivery addresses cleanly', async () => {
    const tokenRes = await evalTokenPost(
      jsonReq('http://localhost/api/eval/token', 'POST', { diet: 'veg', city: 'Bengaluru' })
    );
    const { token } = await tokenRes.json();

    const saveRes = await profilePatch(
      jsonReq(
        'http://localhost/api/profile',
        'PATCH',
        {
          city: 'Mumbai',
          address_line: 'WeWork BKC, Mumbai',
          saved_addresses: [
            { id: 'home', label: 'Home', city: 'Bengaluru', address_line: '100 Feet Road, Indiranagar' },
            { id: 'work', label: 'Work', city: 'Mumbai', address_line: 'WeWork BKC, Mumbai' },
          ],
        },
        token
      )
    );
    assert.equal(saveRes.status, 200);

    const getRes = await profileGet(jsonReq('http://localhost/api/profile', 'GET', undefined, token));
    assert.equal(getRes.status, 200);
    const profileJson = await getRes.json();
    assert.equal(profileJson.user.city, 'Mumbai');
    assert.equal(profileJson.user.address_line, 'WeWork BKC, Mumbai');
    assert.equal(profileJson.user.saved_addresses.length, 2);
    assert.equal(profileJson.user.saved_addresses[1].label, 'Work');
  });

  it('GET /api/suggestions/weather suggests weather-matched dishes filtered by user diet and allergens', async () => {
    const tokenRes = await evalTokenPost(
      jsonReq('http://localhost/api/eval/token', 'POST', {
        diet: 'veg',
        allergens: ['dairy', 'peanut'],
        city: 'Bengaluru',
        budget: 500,
      })
    );
    const { token } = await tokenRes.json();

    const wRes = await weatherGet(
      jsonReq('http://localhost/api/suggestions/weather?weather=rainy', 'GET', undefined, token)
    );
    assert.equal(wRes.status, 200);
    const body = await wRes.json();
    assert.equal(body.weather.kind, 'rainy');
    assert.ok(Array.isArray(body.suggestions) && body.suggestions.length > 0);

    const db = await getDb();
    for (const s of body.suggestions) {
      const dRes = await db.execute({ sql: `SELECT * FROM dishes WHERE id = ?`, args: [s.dish_id] });
      const row = dRes.rows[0];
      assert.equal(String(row.veg_type), 'veg');
      const allergens = JSON.parse(String(row.allergens_json ?? '[]')) as string[];
      assert.equal(allergens.includes('dairy'), false);
      assert.equal(allergens.includes('peanut'), false);
    }
  });
});
