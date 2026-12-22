import { NextResponse } from 'next/server';
import { getDb } from '@/lib/db';
import { resolveLlmConfig } from '@/lib/agent';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  const db = await getDb();
  const r = await db.execute('SELECT COUNT(*) as c FROM restaurants');
  const d = await db.execute('SELECT COUNT(*) as c FROM dishes');
  const llm = resolveLlmConfig();
  return NextResponse.json({
    ok: true,
    service: 'twiggy-genie',
    restaurants: Number(r.rows[0].c),
    dishes: Number(d.rows[0].c),
    mcp_endpoint: '/mcp',
    agent_mode: llm ? 'live' : 'deterministic',
    agent_model: llm ? llm.model : 'deterministic-v1',
  });
}
