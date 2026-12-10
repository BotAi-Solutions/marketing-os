// MCP token exchange: swaps a personal MCP token for a short-lived session of the user who created it, so the MCP server acts as them under RLS without holding any secret.
import { withSupabase } from 'npm:@supabase/server@1'
import { createClient, type Session, type SupabaseClient } from 'npm:@supabase/supabase-js@2'
import { hashToken, isMcpToken, seal, unseal } from './seal.ts'

type Cached = { access_token: string; refresh_token: string; expires_at: number }
type TokenRow = {
  id: string
  user_id: string
  scope: string
  include_prospects: boolean
  expires_at: string
  last_used_at: string | null
  session_sealed: string | null
  session_expires_at: string | null
}

/** An access token is handed out only while it has at least this many seconds left. */
const MIN_LIFETIME = 300
/** last_used_at is rewritten at most this often (ms). */
const TOUCH_EVERY = 60_000

class Refused extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message)
  }
}

Deno.serve(
  // 'publishable': the caller shows the project's publishable key (the MCP server does); the MCP token is the real credential.
  withSupabase({ auth: 'publishable' }, async (req, ctx) => {
    try {
      const route = new URL(req.url).pathname.replace(/\/+$/, '').split('/').pop()
      if (req.method !== 'POST' || route !== 'exchange') throw new Refused(404, 'Use POST /mcp-auth/exchange')
      const body = (await req.json().catch(() => null)) as { token?: unknown } | null
      const token = body?.token
      if (!isMcpToken(token)) throw new Refused(401, 'That is not an MCP token.')
      const apikey = req.headers.get('apikey') ?? ''
      return Response.json(await exchange(ctx.supabaseAdmin, apikey, token))
    } catch (err) {
      if (err instanceof Refused) return Response.json({ error: err.message }, { status: err.status })
      console.error('mcp-auth:', err instanceof Error ? err.message : err)
      return Response.json({ error: 'Unexpected error in the mcp-auth function' }, { status: 500 })
    }
  }),
)

async function exchange(admin: SupabaseClient, apikey: string, token: string) {
  const { data, error } = await admin
    .from('mcp_tokens')
    .select('id, user_id, scope, include_prospects, expires_at, last_used_at, session_sealed, session_expires_at')
    .eq('token_hash', await hashToken(token))
    .maybeSingle()
  if (error) throw new Error(`mcp_tokens lookup failed: ${error.message}`)
  const row = data as TokenRow | null
  // One answer for unknown, revoked and expired tokens, so nothing is learned by probing.
  if (!row || Date.parse(row.expires_at) <= Date.now()) throw new Refused(401, 'This MCP token is not valid. It may have been revoked or expired.')

  const now = Math.floor(Date.now() / 1000)
  let session = row.session_sealed ? await unseal<Cached>(token, row.session_sealed).catch(() => null) : null
  let renewed = false
  if (!session || session.expires_at - now < MIN_LIFETIME) {
    const auth = userAuth(apikey)
    session = (session && (await refresh(auth, session.refresh_token))) ?? (await mint(admin, auth, row.user_id))
    renewed = true
  }

  const touch = !row.last_used_at || Date.now() - Date.parse(row.last_used_at) > TOUCH_EVERY
  if (renewed || touch) {
    const update: Record<string, string> = { last_used_at: new Date().toISOString() }
    if (renewed) Object.assign(update, { session_sealed: await seal(token, session), session_expires_at: new Date(session.expires_at * 1000).toISOString() })
    const { error: saveError } = await admin.from('mcp_tokens').update(update).eq('id', row.id)
    if (saveError) console.error('mcp-auth: could not save token use:', saveError.message)
  }
  return { access_token: session.access_token, expires_at: session.expires_at, user_id: row.user_id, token_id: row.id, scope: row.scope, prospects: row.include_prospects }
}

// A stateless Auth client for refresh and verify calls.
const userAuth = (apikey: string) =>
  createClient(Deno.env.get('SUPABASE_URL') ?? '', apikey, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } }).auth

const cached = (session: Session): Cached => ({ access_token: session.access_token, refresh_token: session.refresh_token, expires_at: session.expires_at ?? 0 })

// Renews the cached session; null when the refresh token was revoked or reused, so the caller mints a new one.
async function refresh(auth: SupabaseClient['auth'], refreshToken: string): Promise<Cached | null> {
  const { data, error } = await auth.refreshSession({ refresh_token: refreshToken })
  if (error || !data.session) return null
  return cached(data.session)
}

/** Attempts at minting before giving up; each new link replaces the user's previous one, so concurrent mints can collide. */
const MINT_ATTEMPTS = 4

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

// Starts a new session for the token's user with a one-time magic-link hash (no email is sent). Rate-limited by Auth, so it runs only when no cached session can be refreshed.
async function mint(admin: SupabaseClient, auth: SupabaseClient['auth'], userId: string): Promise<Cached> {
  const { data: found, error: userError } = await admin.auth.admin.getUserById(userId)
  const email = found?.user?.email
  if (userError || !email) throw new Refused(401, 'The account behind this MCP token no longer exists.')
  for (let attempt = 1; ; attempt++) {
    const { data: link, error: linkError } = await admin.auth.admin.generateLink({ type: 'magiclink', email })
    if (linkError || !link.properties?.hashed_token) throw new Error(`generateLink failed: ${linkError?.message ?? 'no hashed token'}`)
    const { data, error } = await auth.verifyOtp({ token_hash: link.properties.hashed_token, type: 'magiclink' })
    if (error?.status === 429) throw new Refused(503, 'Supabase Auth is rate-limiting sign-ins; try again in a few minutes.')
    if (!error && data.session) return cached(data.session)
    // Another mint for the same user replaced this link before it was used: wait a random moment and try again.
    if (attempt >= MINT_ATTEMPTS) throw new Error(`verifyOtp failed after ${attempt} attempts: ${error?.message ?? 'no session'}`)
    await pause(150 + Math.random() * 350 * attempt)
  }
}
