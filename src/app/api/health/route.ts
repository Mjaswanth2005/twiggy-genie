import { NextResponse } from 'next/server';
import { getDb } from '@/lib/db';
import { resolveLlmConfig } from '@/lib/agent';
import { getSupabaseUrl } from '@/lib/supabase';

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
    db_dialect: db.dialect,
    supabase_configured: Boolean(getSupabaseUrl()),
    agent_framework: llm.provider,
    agent_mode: llm.configured ? 'mastra-live' : 'mastra-missing-key',
    agent_model: llm.model,
    agent_providers: llm.providers,
  });
}
