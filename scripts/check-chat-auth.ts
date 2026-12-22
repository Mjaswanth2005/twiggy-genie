import assert from 'node:assert/strict';

const BASE_URL = process.env.TWIGGY_URL ?? 'http://127.0.0.1:3000';

async function main() {
  // 1. Stale/invalid bearer token must return 401 (never 500 or raw crash)
  const staleRes = await fetch(`${BASE_URL}/api/chat`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer twg_stale_nonexistent_token',
    },
    body: JSON.stringify({ message: 'hi' }),
  });
  assert.equal(staleRes.status, 401, `Expected 401 for stale token, got ${staleRes.status}`);
  console.log('✓ POST /api/chat returns 401 on stale bearer token');

  // 2. Valid token must stream SSE 200 and emit event: done
  const tokRes = await fetch(`${BASE_URL}/api/eval/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ diet: 'veg', allergens: ['peanut'], city: 'Bengaluru', budget: 500 }),
  });
  assert.equal(tokRes.status, 201);
  const { token } = (await tokRes.json()) as { token: string };

  const chatRes = await fetch(`${BASE_URL}/api/chat`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ message: 'order something spicy under 300 in 30 minutes, no peanuts, I am vegetarian' }),
  });
  assert.equal(chatRes.status, 200, `Expected 200 SSE from /api/chat, got ${chatRes.status}`);
  const sseText = await chatRes.text();
  assert.ok(sseText.includes('event: preview'), 'Expected event: preview for Intent #1');
  assert.ok(sseText.includes('event: done'), 'Expected event: done from /api/chat SSE');
  assert.ok(!sseText.includes('"placed_order":true'), 'Must not place order without confirmation');
  console.log('✓ POST /api/chat streams SSE 200 with preview + done for Intent #1');

  // 3. Malformed / null JSON body must return 400 (never 500)
  const badJsonRes = await fetch(`${BASE_URL}/api/chat`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: '{invalid',
  });
  assert.equal(badJsonRes.status, 400, `Expected 400 for malformed JSON, got ${badJsonRes.status}`);
  const nullJsonRes = await fetch(`${BASE_URL}/api/chat`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: 'null',
  });
  assert.equal(nullJsonRes.status, 400, `Expected 400 for null JSON, got ${nullJsonRes.status}`);
  console.log('✓ POST /api/chat returns 400 on malformed/null JSON bodies');
}

main().catch((err) => {
  console.error('Chat auth check failed:', err);
  process.exit(1);
});
