// Live tests for MCP tokens: the kareernxt bot creates one the way the console does, uses it in the header and in the URL, and revokes it; checks mcp-auth, the table's grants and cleanup.
import assert from 'node:assert/strict'
import { createHash, randomBytes } from 'node:crypto'
import { after, before, test } from 'node:test'
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { loadEnvFile, readSupabaseConfig } from '../../src/config.ts'
import { createHttpApp } from '../../src/http.ts'
import { serveNode } from '../../src/node-http.ts'

loadEnvFile()
const RUN = Math.random().toString(36).slice(2, 8)
const NAME = `MCP token test ${RUN}`
const config = readSupabaseConfig()

type Exchanged = { access_token: string; expires_at: number; user_id: string; token_id: string; scope: string }

// The same steps as the console: random token, SHA-256 stored, prefix kept for display.
function newToken() {
  const token = `bmcp_${randomBytes(32).toString('base64url')}`
  return { token, hash: createHash('sha256').update(token).digest('hex'), prefix: token.slice(0, 9) }
}

async function signIn(slug: 'kareernxt' | 'botai-services'): Promise<{ db: SupabaseClient; userId: string }> {
  const key = slug.toUpperCase().replaceAll('-', '_')
  const db = createClient(config.supabaseUrl, config.publishableKey, { auth: { persistSession: false, autoRefreshToken: false } })
  const { data, error } = await db.auth.signInWithPassword({ email: process.env[`BRAIN_BOT_${key}_EMAIL`] ?? '', password: process.env[`BRAIN_BOT_${key}_PASSWORD`] ?? '' })
  if (error || !data.session) throw error ?? new Error('no session')
  return { db, userId: data.user.id }
}

async function create(db: SupabaseClient, suffix: string, days = 30) {
  const t = newToken()
  const { data, error } = await db
    .from('mcp_tokens')
    .insert({ name: `${NAME} ${suffix}`, token_prefix: t.prefix, token_hash: t.hash, expires_at: new Date(Date.now() + days * 86_400_000).toISOString() })
    .select('id')
    .single()
  if (error) throw error
  return { ...t, id: (data as { id: string }).id }
}

const exchange = (token: string) =>
  fetch(`${config.supabaseUrl}/functions/v1/mcp-auth/exchange`, {
    method: 'POST',
    headers: { apikey: config.publishableKey, 'content-type': 'application/json' },
    body: JSON.stringify({ token }),
  })

async function connect(url: URL, headers: Record<string, string> = {}): Promise<Client> {
  const client = new Client({ name: 'token-live-test', version: '0.0.0' })
  await client.connect(new StreamableHTTPClientTransport(url, { requestInit: { headers } }))
  return client
}

async function listProjects(client: Client): Promise<string> {
  const result = (await client.callTool({ name: 'list_projects', arguments: {} })) as { content: { text?: string }[]; isError?: boolean }
  assert.notEqual(result.isError, true, result.content[0]?.text)
  return result.content.map((c) => c.text ?? '').join('\n')
}

let server: Awaited<ReturnType<typeof serveNode>>
let kareer: Awaited<ReturnType<typeof signIn>>
let botai: Awaited<ReturnType<typeof signIn>>
let main: Awaited<ReturnType<typeof create>>
const clients: Client[] = []

before(async () => {
  server = await serveNode(createHttpApp(config), 0)
  ;[kareer, botai] = await Promise.all([signIn('kareernxt'), signIn('botai-services')])
  main = await create(kareer.db, 'main')
})

after(async () => {
  for (const client of clients) await client.close().catch(() => {})
  for (const bot of [kareer, botai]) if (bot) await bot.db.from('mcp_tokens').delete().like('name', `${NAME}%`)
  await new Promise((resolve) => server?.close(resolve))
})

test('mcp-auth swaps the token for a session of its owner and reuses that session', async () => {
  const first = await exchange(main.token)
  assert.equal(first.status, 200, await first.clone().text())
  const a = (await first.json()) as Exchanged
  assert.equal(a.user_id, kareer.userId)
  assert.equal(a.token_id, main.id)
  assert.equal(a.scope, 'read')
  assert.ok(a.expires_at - Date.now() / 1000 > 300, 'at least five minutes left')

  const b = (await (await exchange(main.token)).json()) as Exchanged
  assert.equal(b.access_token, a.access_token, 'the sealed session is reused, not minted again')

  // The session acts as the bot under RLS: it sees its own token row.
  const asOwner = createClient(config.supabaseUrl, config.publishableKey, { accessToken: async () => a.access_token })
  const { data } = await asOwner.from('mcp_tokens').select('id, last_used_at').eq('id', main.id).single()
  assert.ok((data as { last_used_at: string | null }).last_used_at, 'last use is recorded')
})

test('the token works in the Authorization header and in the URL', async () => {
  const byHeader = await connect(new URL(`${server.url}/mcp`), { Authorization: `Bearer ${main.token}` })
  clients.push(byHeader)
  assert.match(await listProjects(byHeader), /- kareernxt: KareerNXT/)

  const byUrl = await connect(new URL(`${server.url}/mcp/${main.token}`))
  clients.push(byUrl)
  const listed = await listProjects(byUrl)
  assert.match(listed, /- kareernxt: KareerNXT/)
  assert.doesNotMatch(listed, /botai-services/)
})

test('users see only their own tokens, never the hash or the sealed session, and cannot plant tokens for others', async () => {
  const theirs = await botai.db.from('mcp_tokens').select('id').eq('id', main.id)
  assert.deepEqual(theirs.data, [])
  for (const column of ['token_hash', 'session_sealed', 'user_id']) {
    const { error } = await kareer.db.from('mcp_tokens').select(column).eq('id', main.id)
    assert.ok(error, `${column} is not readable`)
  }
  const t = newToken()
  const planted = await botai.db
    .from('mcp_tokens')
    .insert({ user_id: kareer.userId, name: `${NAME} planted`, token_prefix: t.prefix, token_hash: t.hash, expires_at: new Date(Date.now() + 86_400_000).toISOString() })
  assert.ok(planted.error, 'user_id cannot be chosen')
  const tooLong = await kareer.db
    .from('mcp_tokens')
    .insert({ name: `${NAME} long`, token_prefix: t.prefix, token_hash: t.hash, expires_at: new Date(Date.now() + 400 * 86_400_000).toISOString() })
  assert.ok(tooLong.error, 'at most a year')
})

test('a user holds at most 10 tokens', async () => {
  const { count } = await botai.db.from('mcp_tokens').select('id', { count: 'exact', head: true })
  for (let i = count ?? 0; i < 10; i++) await create(botai.db, `cap ${i}`)
  const t = newToken()
  const eleventh = await botai.db.from('mcp_tokens').insert({ name: `${NAME} cap 11`, token_prefix: t.prefix, token_hash: t.hash, expires_at: new Date(Date.now() + 86_400_000).toISOString() })
  assert.match(eleventh.error?.message ?? '', /already have 10 MCP tokens/)
})

test('unknown, malformed and revoked tokens are refused', async () => {
  const unknown = await exchange(newToken().token)
  assert.equal(unknown.status, 401)
  const malformed = await exchange('bmcp_nope')
  assert.equal(malformed.status, 401)
  const noKey = await fetch(`${config.supabaseUrl}/functions/v1/mcp-auth/exchange`, { method: 'POST', body: JSON.stringify({ token: main.token }) })
  assert.equal(noKey.status, 401, 'the publishable key is required')

  const doomed = await create(kareer.db, 'revoked')
  assert.equal((await exchange(doomed.token)).status, 200)
  const { error } = await kareer.db.from('mcp_tokens').delete().eq('id', doomed.id)
  assert.equal(error, null)
  const after = await exchange(doomed.token)
  assert.equal(after.status, 401)
  assert.match(((await after.json()) as { error: string }).error, /revoked or expired/)

  // A fresh server has nothing cached, so the revoked token is refused at once.
  const res = await fetch(`${server.url}/mcp/${doomed.token}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
  })
  assert.equal(res.status, 401)
  assert.match(res.headers.get('www-authenticate') ?? '', /invalid_token/)
})
