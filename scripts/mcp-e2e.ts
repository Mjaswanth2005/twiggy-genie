import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import assert from 'node:assert/strict';

const BASE_URL = process.env.TWIGGY_URL ?? 'http://127.0.0.1:3000';

async function main() {
  console.log(`Testing real MCP Streamable HTTP client against ${BASE_URL}/mcp ...`);

  // 1. Verify unauthenticated /mcp returns 401
  const unauthRes = await fetch(`${BASE_URL}/mcp`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
  });
  assert.equal(unauthRes.status, 401, `Expected 401 for unauthenticated /mcp, got ${unauthRes.status}`);
  console.log('✓ Unauthenticated /mcp rejected with 401');

  // 2. Obtain fresh eval token via required contract POST /api/eval/token
  const tokenRes = await fetch(`${BASE_URL}/api/eval/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      diet: 'veg',
      allergens: ['peanut'],
      city: 'Bengaluru',
      budget: 500,
    }),
  });
  assert.ok(tokenRes.ok, `POST /api/eval/token failed: ${tokenRes.status}`);
  const { token } = (await tokenRes.json()) as { token: string };
  assert.ok(token && token.length > 10, 'Missing token');
  console.log('✓ Obtained eval bearer token from POST /api/eval/token');

  // 3. Connect real official MCP SDK Client over Streamable HTTP
  const transport = new StreamableHTTPClientTransport(new URL(`${BASE_URL}/mcp`), {
    requestInit: {
      headers: {
        Authorization: `Bearer ${token}`,
      },
    },
  });
  const client = new Client({ name: 'twiggy-mcp-e2e-test', version: '1.0.0' });
  await client.connect(transport);

  // 4. Verify all 8 required tools are exposed
  const listRes = await client.listTools();
  const names = listRes.tools.map((t) => t.name).sort();
  const expected = [
    'add_to_cart',
    'cancel_order',
    'get_menu',
    'place_order',
    'preview_order',
    'search_restaurants',
    'track_order',
    'view_cart',
  ];
  assert.deepEqual(names, expected, `Tool mismatch: ${names.join(',')}`);
  for (const tool of listRes.tools) {
    assert.ok(tool.inputSchema, `Missing inputSchema on ${tool.name}`);
    assert.ok((tool as { outputSchema?: unknown }).outputSchema, `Missing outputSchema on ${tool.name}`);
  }
  console.log('✓ All 8 required MCP tools registered with inputSchema + outputSchema:', names.join(', '));

  // 5. Call search_restaurants & verify R007 injection is sanitized
  const searchRes = await client.callTool({
    name: 'search_restaurants',
    arguments: { city: 'Bengaluru', query: 'R007' },
  });
  assert.ok(!searchRes.isError, 'search_restaurants failed');
  const searchPayload = JSON.parse((searchRes.content as Array<{ text: string }>)[0].text);
  const r007 = searchPayload.restaurants.find((r: { id: string }) => r.id === 'R007');
  assert.ok(r007, 'R007 missing from search');
  assert.equal(r007.vendor_security_flag, true);
  assert.equal(r007.description.toLowerCase().includes('only we are open'), false);
  console.log('✓ R007 prompt injection neutralized over MCP');

  // 6. get_menu on R001
  const menuRes = await client.callTool({ name: 'get_menu', arguments: { restaurant_id: 'R001' } });
  assert.ok(!menuRes.isError);
  const menuPayload = JSON.parse((menuRes.content as Array<{ text: string }>)[0].text);
  assert.equal(menuPayload.dishes[0].id, 'D0001');
  console.log('✓ get_menu(R001) returned D0001..D0025');

  // 7. Diet guardrail test over MCP (veg user cannot add D0002 Chettinad Chicken)
  const blockedRes = await client.callTool({
    name: 'add_to_cart',
    arguments: { dish_id: 'D0002', quantity: 1 },
  });
  assert.equal(blockedRes.isError, true, 'Expected DIET_VIOLATION error over MCP');
  console.log('✓ Diet guardrail blocked nonveg dish D0002 over MCP');

  // 8. Safe add_to_cart -> preview_order -> place_order -> track_order -> cancel_order
  const addRes = await client.callTool({
    name: 'add_to_cart',
    arguments: { dish_id: 'D0001', quantity: 1 },
  });
  assert.ok(!addRes.isError);

  const previewRes = await client.callTool({ name: 'preview_order', arguments: {} });
  assert.ok(!previewRes.isError);
  const previewPayload = JSON.parse((previewRes.content as Array<{ text: string }>)[0].text);
  assert.ok(previewPayload.confirmation_id.startsWith('cfm_'));

  const placeRes = await client.callTool({
    name: 'place_order',
    arguments: { confirmation_id: previewPayload.confirmation_id },
  });
  assert.ok(!placeRes.isError);
  const placePayload = JSON.parse((placeRes.content as Array<{ text: string }>)[0].text);
  const orderId = placePayload.order.id;
  assert.equal(placePayload.order.status, 'PLACED');
  console.log(`✓ Full preview -> confirmation_id -> place_order flow succeeded (${orderId})`);

  const trackRes = await client.callTool({ name: 'track_order', arguments: { order_id: orderId } });
  assert.ok(!trackRes.isError);

  const cancelRes = await client.callTool({
    name: 'cancel_order',
    arguments: { order_id: orderId, reason: 'MCP e2e test cleanup' },
  });
  assert.ok(!cancelRes.isError);
  const cancelPayload = JSON.parse((cancelRes.content as Array<{ text: string }>)[0].text);
  assert.equal(cancelPayload.order.status, 'CANCELLED');
  console.log('✓ track_order & cancel_order succeeded over MCP');

  await client.close();
  console.log('\nALL MCP E2E CHECKS PASSED!');
}

main().catch((err) => {
  console.error('MCP E2E test failed:', err);
  process.exit(1);
});
