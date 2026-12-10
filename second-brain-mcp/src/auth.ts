// Verifies the bearer token on remote requests: an MCP token from the console (swapped for a user session by the mcp-auth Edge Function) or a Supabase access token, checked against the project's signing keys.
import { createHash } from 'node:crypto'
import { OAuthError, OAuthErrorCode, type AuthInfo, type OAuthTokenVerifier } from '@modelcontextprotocol/server'
import { createClient, isAuthError, isAuthRetryableFetchError } from '@supabase/supabase-js'
import type { SupabaseConfig } from './config.ts'
import type { Caller } from './workspace.ts'

/** `bmcp_` plus 32 random bytes as unpadded base64url, created in the console under MCP access. */
export const MCP_TOKEN = /^bmcp_[A-Za-z0-9_-]{43}$/

/** How long a swapped MCP token is trusted before mcp-auth is asked again; also the most a revoked token keeps working. */
export const MCP_TOKEN_TTL_MS = 60_000
/** How long a refused MCP token is remembered, so a misconfigured client cannot hammer mcp-auth. */
const REFUSAL_TTL_MS = 30_000
const CACHE_LIMIT = 500

type Exchanged = { access_token: string; expires_at: number; user_id: string; token_id: string; scope: string; prospects?: boolean }
type Cached = { until: number; result: AuthInfo | OAuthError }

const invalid = (message: string) => new OAuthError(OAuthErrorCode.InvalidToken, message)
const unreachable = (message: string) => new OAuthError(OAuthErrorCode.ServerError, message)

export function createTokenVerifier(config: SupabaseConfig, fetchImpl: typeof fetch = fetch): OAuthTokenVerifier {
  // One client for the process: it caches the project's public signing keys, so most checks need no network call.
  const auth = createClient(config.supabaseUrl, config.publishableKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  }).auth
  const issuer = `${config.supabaseUrl}/auth/v1`
  // Keyed by the token's SHA-256, so raw MCP tokens are never kept in memory longer than a request.
  const cache = new Map<string, Cached>()

  // Checks a Supabase access token: signature, issuer, a real signed-in user, expiry.
  async function verifyJwt(token: string): Promise<AuthInfo> {
    let result: Awaited<ReturnType<typeof auth.getClaims>>
    try {
      result = await auth.getClaims(token)
    } catch (error) {
      throw unreachable(`Could not check the token: ${(error as Error).message}`)
    }
    const { data, error } = result
    if (error && (isAuthRetryableFetchError(error) || !isAuthError(error))) throw unreachable('Could not reach Supabase Auth to check the token.')
    if (error || !data) throw invalid(error?.message ?? 'The token could not be verified.')
    const claims = data.claims as Record<string, unknown>
    if (claims.iss !== issuer) throw invalid('The token was issued by a different Supabase project.')
    if (claims.role !== 'authenticated' || claims.aud !== 'authenticated' || typeof claims.sub !== 'string') throw invalid('Sign in as a user; anonymous and service tokens are not accepted.')
    if (claims.is_anonymous === true) throw invalid('Anonymous sign-ins are not accepted.')
    if (typeof claims.exp !== 'number') throw invalid('The token has no expiry.')
    return {
      token,
      clientId: typeof claims.client_id === 'string' ? claims.client_id : 'supabase-session',
      // Session tokens never grant write or prospects; only an MCP token created with them does.
      scopes: [],
      expiresAt: claims.exp,
      extra: { userId: claims.sub, email: typeof claims.email === 'string' ? claims.email : null },
    }
  }

  // Asks mcp-auth for a session of the token's owner. The returned AuthInfo carries that session, never the MCP token.
  async function exchange(token: string): Promise<AuthInfo> {
    let res: Response
    try {
      res = await fetchImpl(`${config.supabaseUrl}/functions/v1/mcp-auth/exchange`, {
        method: 'POST',
        headers: { apikey: config.publishableKey, 'content-type': 'application/json' },
        body: JSON.stringify({ token }),
      })
    } catch {
      throw unreachable('Could not reach the MCP token service.')
    }
    const body = (await res.json().catch(() => null)) as (Partial<Exchanged> & { error?: string }) | null
    if (res.status === 401) throw invalid(body?.error ?? 'This MCP token is not valid. It may have been revoked or expired.')
    if (!res.ok || typeof body?.access_token !== 'string') throw unreachable(`The MCP token service failed (${res.status}): ${body?.error ?? 'no session returned'}`)
    const info = await verifyJwt(body.access_token)
    if (info.extra?.userId !== body.user_id) throw unreachable('The MCP token service returned a session for another user.')
    // Scopes the server grants: 'read' always, 'write' for read-and-write tokens, 'prospects' when the token may see Prospects.
    const scopes = ['read', ...(body.scope === 'write' ? ['write'] : []), ...(body.prospects === true ? ['prospects'] : [])]
    return { ...info, clientId: `mcp-token:${body.token_id}`, scopes }
  }

  function remember(key: string, result: AuthInfo | OAuthError, until: number) {
    cache.delete(key)
    cache.set(key, { until, result })
    // Map keeps insertion order, so the first key is the oldest.
    if (cache.size > CACHE_LIMIT) cache.delete(cache.keys().next().value as string)
  }

  return {
    async verifyAccessToken(token): Promise<AuthInfo> {
      if (!token.startsWith('bmcp_')) return verifyJwt(token)
      if (!MCP_TOKEN.test(token)) throw invalid('That is not a complete MCP token. Copy it again from MCP access in the console.')

      const key = createHash('sha256').update(token).digest('hex')
      const now = Date.now()
      const hit = cache.get(key)
      if (hit && hit.until > now) {
        if (hit.result instanceof OAuthError) throw hit.result
        return hit.result
      }
      try {
        const info = await exchange(token)
        // Until the TTL or a minute before the session expires, whichever is first.
        remember(key, info, Math.min(now + MCP_TOKEN_TTL_MS, (info.expiresAt ?? 0) * 1000 - 60_000))
        return info
      } catch (error) {
        if (error instanceof OAuthError && error.code === OAuthErrorCode.InvalidToken) remember(key, error, now + REFUSAL_TTL_MS)
        else cache.delete(key)
        throw error
      }
    },
  }
}

// The verified caller behind a request, for the workspace that runs its tools.
export function callerOf(authInfo: AuthInfo | undefined): Caller {
  const userId = authInfo?.extra?.userId
  if (!authInfo || typeof userId !== 'string') throw new Error('The request reached the MCP server without a verified token.')
  const email = authInfo.extra?.email
  return { token: authInfo.token, userId, email: typeof email === 'string' ? email : null }
}
