// The remote face: a web-standard fetch handler that checks the caller's token (an MCP token or a Supabase session) and serves the tools over Streamable HTTP at /mcp.
import { bearerAuthChallengeResponse, createMcpHandler, OAuthError, OAuthErrorCode, verifyBearerToken } from '@modelcontextprotocol/server'
import { callerOf, createTokenVerifier } from './auth.ts'
import type { SupabaseConfig } from './config.ts'
import { createServer, SERVER_VERSION } from './server.ts'
import { remoteWorkspace } from './workspace.ts'

export type HttpApp = { fetch(request: Request): Promise<Response> }

// /api/mcp is where Vercel mounts the function and /mcp the public address a rewrite points at it. A last segment is an MCP token, for clients that cannot send headers (ChatGPT).
const MCP_PATH = /^(?:\/api)?\/mcp(?:\/([^/]+))?\/?$/
const ROUTES: Record<string, string> = { info: '/', health: '/health' }

// Tokens travel in the Authorization header or the URL, never in cookies, so any origin may call; the token is what grants access.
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
    (ctx) => {
      // What the token allows: MCP tokens carry 'write' and 'prospects' when created with them; session tokens get neither.
      const scopes = ctx.authInfo?.scopes ?? []
      return createServer({
        workspace: remoteWorkspace(config, callerOf(ctx.authInfo)),
        // Hosted with the console, links point at the address the MCP is served from unless CONSOLE_URL says otherwise.
        consoleUrl: config.consoleUrl ?? (ctx.requestInfo ? new URL(ctx.requestInfo.url).origin : null),
        projectSlugs: null,
        writes: scopes.includes('write'),
        prospects: scopes.includes('prospects'),
      })
    },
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
        auth: {
          header: 'Authorization: Bearer <MCP token>; create one under MCP access in the console',
          url: `${origin}/mcp/<MCP token>, for clients that cannot send headers`,
        },
      })
    }
    const match = MCP_PATH.exec(pathname)
    if (!match) return Response.json({ error: 'not_found', mcp: `${origin}/mcp` }, { status: 404 })

    let authInfo
    try {
      authInfo = await verifyBearerToken(authorization(request, url, match[1]), { verifier })
    } catch (error) {
      return bearerAuthChallengeResponse(error)
    }
    return mcp.fetch(request, { authInfo })
  }

  // The header wins; otherwise the token from the path (/mcp/<token>) or from ?token=, where a Vercel rewrite puts it.
  function authorization(request: Request, url: URL, pathToken: string | undefined): string | null {
    const header = request.headers.get('authorization')
    if (header) return header
    const token = pathToken ?? url.searchParams.get('token')
    if (!token) return null
    // Only revocable MCP tokens belong in a URL; session tokens there would end up in logs.
    if (!token.startsWith('bmcp_')) throw new OAuthError(OAuthErrorCode.InvalidToken, 'Only an MCP token may go in the URL. Send other tokens in the Authorization header.')
    return `Bearer ${token}`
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
