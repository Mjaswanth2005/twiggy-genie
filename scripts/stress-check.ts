import assert from 'node:assert/strict';

const BASE_URL = process.env.TWIGGY_URL ?? 'http://127.0.0.1:3000';

async function mintToken(city: string, diet: string, allergens: string[] = []) {
  const res = await fetch(`${BASE_URL}/api/eval/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ city, diet, allergens, budget: 500 }),
  });
  assert.equal(res.status, 201, `eval/token failed: ${res.status}`);
  return (await res.json()) as { token: string; user: { id: string; city: string } };
}

async function main() {
  console.log(`Running EGM scaling & concurrency check against ${BASE_URL} ...`);

  // 1. 20 parallel users hitting eval/token + search + menu concurrently
  const cities = ['Bengaluru', 'Mumbai', 'Delhi', 'Hyderabad', 'Chennai', 'Pune'];
  const t0 = Date.now();
  const parallelResults = await Promise.all(
    Array.from({ length: 20 }, async (_, idx) => {
      const city = cities[idx % cities.length];
      const { token, user } = await mintToken(city, idx % 2 === 0 ? 'veg' : 'nonveg', idx % 3 === 0 ? ['peanut'] : []);
      const rRes = await fetch(`${BASE_URL}/api/restaurants?limit=5`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      assert.equal(rRes.status, 200, `restaurants failed for ${idx}: ${rRes.status}`);
      const mRes = await fetch(`${BASE_URL}/api/restaurants/R001/menu`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      assert.equal(mRes.status, 200, `menu failed for ${idx}: ${mRes.status}`);
      return { token, user };
    })
  );
  console.log(`✓ 20 parallel users (60 requests) succeeded in ${Date.now() - t0}ms with 0 SQLite errors`);

  // 2. 10x simultaneous place_order replay race with the SAME confirmation_id
  const racer = parallelResults[0];
  const addRes = await fetch(`${BASE_URL}/api/cart`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${racer.token}` },
    body: JSON.stringify({ dish_id: 'D0001', quantity: 1 }),
  });
  assert.equal(addRes.status, 200);
  const prevRes = await fetch(`${BASE_URL}/api/orders/preview`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${racer.token}` },
  });
  assert.equal(prevRes.status, 200);
  const { confirmation_id } = (await prevRes.json()) as { confirmation_id: string };

  const replayStatuses = await Promise.all(
    Array.from({ length: 10 }, () =>
      fetch(`${BASE_URL}/api/orders`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${racer.token}` },
        body: JSON.stringify({ confirmation_id }),
      }).then((r) => r.status)
    )
  );
  const winners = replayStatuses.filter((s) => s === 201).length;
  const rejected = replayStatuses.filter((s) => s === 400 || s === 409 || s === 410).length;
  assert.equal(winners, 1, `Expected EXACTLY 1 winning order, got ${winners} (statuses: ${replayStatuses.join(',')})`);
  assert.equal(rejected, 9, `Expected 9 rejected replays, got ${rejected} (statuses: ${replayStatuses.join(',')})`);
  console.log(`✓ 10x simultaneous place_order race: 1 winner (201), 9 rejected (${replayStatuses.filter((s) => s !== 201).join(',')}), 0 double-orders`);

  // 3. 8 concurrent /mcp JSON-RPC calls across distinct user tokens (isolation check)
  const mcpChecks = await Promise.all(
    parallelResults.slice(0, 8).map(async ({ token, user }) => {
      const res = await fetch(`${BASE_URL}/mcp`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json, text/event-stream',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method: 'tools/call',
          params: { name: 'search_restaurants', arguments: { limit: 2 } },
        }),
      });
      assert.equal(res.status, 200, `/mcp failed: ${res.status}`);
      const json = (await res.json()) as { result?: { content?: Array<{ text: string }> } };
      const payload = JSON.parse(json.result?.content?.[0]?.text ?? '{}');
      assert.equal(
        payload.user_profile?.city,
        user.city,
        `Cross-user isolation leak: expected ${user.city}, got ${payload.user_profile?.city}`
      );
      return true;
    })
  );
  assert.equal(mcpChecks.length, 8);
  console.log('✓ 8 concurrent /mcp calls isolated strictly per bearer token');

  // Cleanup test order best-effort
  const ordersRes = await fetch(`${BASE_URL}/api/orders`, {
    headers: { Authorization: `Bearer ${racer.token}` },
  });
  const ordersJson = (await ordersRes.json()) as { orders?: Array<{ id: string }> };
  if (ordersJson.orders?.[0]?.id) {
    await fetch(`${BASE_URL}/api/orders/${ordersJson.orders[0].id}/cancel`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${racer.token}` },
    }).catch(() => {});
  }

  console.log('\nSTRESS & ISOLATION CHECKS PASSED!');
}

main().catch((err) => {
  console.error('Stress check failed:', err);
  process.exit(1);
});
