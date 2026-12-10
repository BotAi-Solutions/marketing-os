// The remote face: a web-standard fetch handler that checks the caller's Supabase token and serves the tools over Streamable HTTP at /mcp.
import { bearerAuthChallengeResponse, createMcpHandler, verifyBearerToken } from '@modelcontextprotocol/server'
import { callerOf, createTokenVerifier } from './auth.ts'
import type { SupabaseConfig } from './config.ts'
import { createServer, SERVER_VERSION } from './server.ts'
import { remoteWorkspace } from './workspace.ts'

export type HttpApp = { fetch(request: Request): Promise<Response> }

// /api/mcp is where Vercel mounts the function; /mcp is the public address a rewrite points at it.
const MCP_PATHS = new Set(['/mcp', '/api/mcp'])
const ROUTES: Record<string, string> = { info: '/', health: '/health' }

// Tokens travel in the Authorization header, never in cookies, so any origin may call; the token is what grants access.
function withCors(response: Response, request: Request): Response {
  const headers = new Headers(response.headers)
  headers.set('Access-Control-Allow-Origin', '*')
  headers.set('Access-Control-Expose-Headers', 'WWW-Authenticate, Mcp-Session-Id, Mcp-Protocol-Version')
  if (request.method === 'OPTIONS') {
    headers.set('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS')
    headers.set('Access-Control-Allow-Headers', request.headers.get('Access-Control-Request-Headers') ?? 'Authorization, Content-Type, Accept, Mcp-Protocol-Version, Mcp-Session-Id')
    headers.set('Access-Control-Max-Age', '86400')
  }
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers })
}

export function createHttpApp(config: SupabaseConfig): HttpApp {
  const verifier = createTokenVerifier(config)
  const mcp = createMcpHandler(
    (ctx) => createServer({ workspace: remoteWorkspace(config, callerOf(ctx.authInfo)), consoleUrl: config.consoleUrl, projectSlugs: null, writes: false }),
    { onerror: (error) => console.error('mcp:', error.message) },
  )

  async function route(request: Request): Promise<Response> {
    const url = new URL(request.url)
    const { origin } = url
    // Vercel rewrites may hand the function its own path (/api/mcp), so they name the page in ?route= as well.
    const pathname = ROUTES[url.searchParams.get('route') ?? ''] ?? url.pathname
    if (request.method === 'OPTIONS') return new Response(null, { status: 204 })
    if (pathname === '/health') return Response.json({ ok: true, version: SERVER_VERSION })
    if (pathname === '/' && request.method === 'GET') {
      return Response.json({
        name: 'second-brain',
        version: SERVER_VERSION,
        mcp: `${origin}/mcp`,
        transport: 'streamable-http',
        auth: 'Authorization: Bearer <Supabase access token of a Marketing OS user>',
      })
    }
    if (!MCP_PATHS.has(pathname)) return Response.json({ error: 'not_found', mcp: `${origin}/mcp` }, { status: 404 })

    let authInfo
    try {
      authInfo = await verifyBearerToken(request.headers.get('authorization'), { verifier })
    } catch (error) {
      return bearerAuthChallengeResponse(error)
    }
    return mcp.fetch(request, { authInfo })
  }

  return {
    async fetch(request) {
      try {
        return withCors(await route(request), request)
      } catch (error) {
        console.error('http:', error)
        return withCors(Response.json({ error: 'server_error' }, { status: 500 }), request)
      }
    },
  }
}
