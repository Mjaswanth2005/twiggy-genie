import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { extractBearerOnly, getUserByToken } from '@/lib/auth';
import { createTwiggyMcpServer } from '@/lib/mcp-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function corsHeaders(): Record<string, string> {
  return {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, Accept, Mcp-Session-Id, Last-Event-ID',
    'Access-Control-Expose-Headers': 'Mcp-Session-Id',
  };
}

function unauthorizedResponse(): Response {
  return new Response(
    JSON.stringify({
      jsonrpc: '2.0',
      error: {
        code: -32001,
        message: 'Unauthorized: provide a valid Authorization: Bearer <token>. Obtain a test token via POST /api/eval/token.',
      },
      id: null,
    }),
    {
      status: 401,
      headers: {
        'Content-Type': 'application/json',
        'WWW-Authenticate': 'Bearer realm="twiggy-mcp"',
        ...corsHeaders(),
      },
    }
  );
}

async function handleMcp(req: Request): Promise<Response> {
  const token = extractBearerOnly(req);
  const user = await getUserByToken(token);
  if (!user) {
    return unauthorizedResponse();
  }

  // Stateless per-request McpServer & transport bound strictly to the authenticated user.
  // Never pre-read req.json() before passing req into transport.handleRequest().
  const server = createTwiggyMcpServer(user);
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });

  try {
    await server.connect(transport);
    const response = await transport.handleRequest(req);
    const headers = new Headers(response.headers);
    for (const [k, v] of Object.entries(corsHeaders())) {
      headers.set(k, v);
    }
    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers,
    });
  } catch (err) {
    console.error('[MCP /mcp Error]', err);
    return new Response(
      JSON.stringify({
        jsonrpc: '2.0',
        error: {
          code: -32603,
          message: err instanceof Error ? err.message : 'Internal MCP server error',
        },
        id: null,
      }),
      {
        status: 500,
        headers: { 'Content-Type': 'application/json', ...corsHeaders() },
      }
    );
  } finally {
    await server.close().catch(() => {});
  }
}

export async function POST(req: Request) {
  return handleMcp(req);
}

export async function GET(req: Request) {
  const token = extractBearerOnly(req);
  const user = await getUserByToken(token);
  if (!user) {
    return unauthorizedResponse();
  }
  return new Response(
    JSON.stringify({
      jsonrpc: '2.0',
      error: {
        code: -32000,
        message: 'Stateless MCP server: use POST /mcp for JSON-RPC requests.',
      },
      id: null,
    }),
    {
      status: 405,
      headers: {
        'Content-Type': 'application/json',
        Allow: 'POST, OPTIONS',
        ...corsHeaders(),
      },
    }
  );
}

export async function DELETE() {
  return new Response(null, { status: 405, headers: { Allow: 'POST, OPTIONS', ...corsHeaders() } });
}

export async function OPTIONS() {
  return new Response(null, { status: 204, headers: corsHeaders() });
}
