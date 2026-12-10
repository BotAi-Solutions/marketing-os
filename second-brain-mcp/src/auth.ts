// Verifies the bearer token on remote requests: a Supabase access token for a signed-in user of this project, checked against its signing keys.
import { OAuthError, OAuthErrorCode, type AuthInfo, type OAuthTokenVerifier } from '@modelcontextprotocol/server'
import { createClient, isAuthError, isAuthRetryableFetchError } from '@supabase/supabase-js'
import type { SupabaseConfig } from './config.ts'
import type { Caller } from './workspace.ts'

const invalid = (message: string) => new OAuthError(OAuthErrorCode.InvalidToken, message)

// Accepts session tokens from the console's sign-in and, once the OAuth server is on, tokens Supabase issues to MCP clients (they add client_id).
export function createTokenVerifier(config: SupabaseConfig): OAuthTokenVerifier {
  // One client for the process: it caches the project's public signing keys, so most checks need no network call.
  const auth = createClient(config.supabaseUrl, config.publishableKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  }).auth
  const issuer = `${config.supabaseUrl}/auth/v1`

  return {
    async verifyAccessToken(token): Promise<AuthInfo> {
      let result: Awaited<ReturnType<typeof auth.getClaims>>
      try {
        result = await auth.getClaims(token)
      } catch (error) {
        throw new OAuthError(OAuthErrorCode.ServerError, `Could not check the token: ${(error as Error).message}`)
      }
      const { data, error } = result
      if (error && (isAuthRetryableFetchError(error) || !isAuthError(error))) throw new OAuthError(OAuthErrorCode.ServerError, 'Could not reach Supabase Auth to check the token.')
      if (error || !data) throw invalid(error?.message ?? 'The token could not be verified.')
      const claims = data.claims as Record<string, unknown>
      if (claims.iss !== issuer) throw invalid('The token was issued by a different Supabase project.')
      if (claims.role !== 'authenticated' || claims.aud !== 'authenticated' || typeof claims.sub !== 'string') throw invalid('Sign in as a user; anonymous and service tokens are not accepted.')
      if (claims.is_anonymous === true) throw invalid('Anonymous sign-ins are not accepted.')
      if (typeof claims.exp !== 'number') throw invalid('The token has no expiry.')
      return {
        token,
        clientId: typeof claims.client_id === 'string' ? claims.client_id : 'supabase-session',
        scopes: typeof claims.scope === 'string' ? claims.scope.split(' ').filter(Boolean) : [],
        expiresAt: claims.exp,
        extra: { userId: claims.sub, email: typeof claims.email === 'string' ? claims.email : null },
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
