// Live tests for Phase E over HTTP with MCP tokens as the kareernxt bot: search and fetch across records and the Second Brain, and the workflow prompts per token; cleans up after.
import assert from 'node:assert/strict'
import { createHash, randomBytes } from 'node:crypto'
import { after, before, test } from 'node:test'
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { loadEnvFile, readSupabaseConfig } from '../../src/config.ts'
import { createHttpApp } from '../../src/http.ts'
import { serveNode } from '../../src/node-http.ts'
import { ALL_SECTIONS } from '../../src/registry.ts'

loadEnvFile()
const RUN = Math.random().toString(36).slice(2, 8)
const TITLE = `MCP research test ${RUN}`
// A made-up word only this run's records contain, so search results are predictable.
const MARKER = `zorblax${RUN}`
const BRAIN_ID = `test:research-${RUN}`
const config = readSupabaseConfig()

type Call = { text: string; isError: boolean; structured: Record<string, unknown> | undefined }

let server: Awaited<ReturnType<typeof serveNode>>
let db: SupabaseClient
const clients: Client[] = []
let reader: Client
let writer: Client
let full: Client

async function connectWith(scope: 'read' | 'write', prospects = false): Promise<Client> {
  const token = `bmcp_${randomBytes(32).toString('base64url')}`
  const { error } = await db.from('mcp_tokens').insert({
    name: `${TITLE} ${scope}${prospects ? '+prospects' : ''}`,
    token_prefix: token.slice(0, 9),
    token_hash: createHash('sha256').update(token).digest('hex'),
    expires_at: new Date(Date.now() + 86_400_000).toISOString(),
    scope,
    include_prospects: prospects,
  })
  if (error) throw error
  const client = new Client({ name: 'research-live-test', version: '0.0.0' })
  await client.connect(new StreamableHTTPClientTransport(new URL(`${server.url}/mcp`), { requestInit: { headers: { Authorization: `Bearer ${token}` } } }))
  clients.push(client)
  return client
}

async function call(client: Client, name: string, args: Record<string, unknown>): Promise<Call> {
  const result = (await client.callTool({ name, arguments: args })) as { content: { text?: string }[]; isError?: boolean; structuredContent?: Record<string, unknown> }
  return { text: result.content.map((c) => c.text ?? '').join('\n'), isError: result.isError === true, structured: result.structuredContent }
}

const idOf = (text: string) => /\(id ([0-9a-f-]{36})/.exec(text)?.[1] ?? assert.fail(`no id in:\n${text}`)
type Hit = { id: string; title: string; url: string }
// Links use CONSOLE_URL when it is set, otherwise the address the MCP is served from.
const consoleBase = () => config.consoleUrl ?? server.url

let hookId: string
let postId: string
let prospectId: string

before(async () => {
  server = await serveNode(createHttpApp(config), 0)
  db = createClient(config.supabaseUrl, config.publishableKey, { auth: { persistSession: false, autoRefreshToken: false } })
  const { error } = await db.auth.signInWithPassword({ email: process.env.BRAIN_BOT_KAREERNXT_EMAIL ?? '', password: process.env.BRAIN_BOT_KAREERNXT_PASSWORD ?? '' })
  if (error) throw error
  ;[reader, writer, full] = await Promise.all([connectWith('read'), connectWith('write'), connectWith('write', true)])

  const made = await call(writer, 'marketing_create_records', {
    records: [
      { ref: 'hook', section: 'hooks', title: `${TITLE} ${MARKER} hook`, values: { status: 'Testing' } },
      { section: 'linkedin-posts', title: `${TITLE} post`, values: { body: `A story about ${MARKER} and parents.`, hook_id: '@hook' } },
    ],
  })
  assert.equal(made.isError, false, made.text)
  hookId = /- [^\n]*hook \(id ([0-9a-f-]{36})/.exec(made.text)?.[1] ?? assert.fail(made.text)
  postId = /- [^\n]*post \(id ([0-9a-f-]{36})/.exec(made.text)?.[1] ?? assert.fail(made.text)
  prospectId = idOf((await call(full, 'marketing_create_record', { section: 'prospects', title: `${TITLE} prospect ${MARKER}` })).text)

  const saved = await call(writer, 'brain_upsert', {
    source: 'marketing',
    doc_type: 'research',
    external_id: BRAIN_ID,
    title: `Tier-2 families find JEE coaching too expensive (${RUN})`,
    content: 'Parents in tier-2 cities say engineering entrance coaching costs too much and look for cheaper ways for their children to prepare.',
    metadata: { url: 'https://example.com/research/coaching-costs' },
  })
  assert.equal(saved.isError, false, saved.text)
})

after(async () => {
  for (const client of clients) await client.close().catch(() => {})
  for (const section of ALL_SECTIONS) await db.from(section.table).delete().like('title', `${TITLE}%`)
  await db.from('brain_documents').delete().eq('external_id', BRAIN_ID)
  await db.from('mcp_tokens').delete().like('name', `${TITLE}%`)
  await new Promise((resolve) => server?.close(resolve))
})

test('search and fetch are read-only tools every remote token gets', async () => {
  for (const client of [reader, writer]) {
    const tools = (await client.listTools()).tools
    for (const name of ['search', 'fetch']) {
      const tool = tools.find((t) => t.name === name)
      assert.equal(tool?.annotations?.readOnlyHint, true, name)
      assert.ok(tool?.outputSchema, `${name} declares an output schema`)
    }
    const argsOf = (name: string) => Object.keys((tools.find((t) => t.name === name)?.inputSchema.properties ?? {}) as object)
    assert.deepEqual(argsOf('search'), ['query'])
    assert.deepEqual(argsOf('fetch'), ['id'])
  }
})

test('search finds records by title and by text, with ids, titles and console links, as JSON text and structured content', async () => {
  const found = await call(reader, 'search', { query: `${MARKER} hooks` })
  assert.equal(found.isError, false, found.text)
  assert.deepEqual(JSON.parse(found.text), found.structured)
  const results = (found.structured?.results ?? []) as Hit[]
  const hook = results.find((r) => r.id === `hooks:${hookId}`)
  const post = results.find((r) => r.id === `linkedin-posts:${postId}`)
  assert.ok(hook, `the hook is missing from ${found.text}`)
  assert.ok(post, `the post (matched by its body) is missing from ${found.text}`)
  assert.equal(hook.title, `${TITLE} ${MARKER} hook (Hook, Testing)`)
  assert.equal(hook.url, `${consoleBase()}/hooks/${hookId}`)
  assert.ok(results.indexOf(hook) < results.indexOf(post), 'a title match ranks above a body match')
  assert.ok(!results.some((r) => r.id.startsWith('prospects:')), 'prospects leaked into search')

  const empty = await call(reader, 'search', { query: '   ' })
  assert.deepEqual(empty.structured, { results: [] })
})

test('search finds Second Brain documents by meaning, citing their own link', async () => {
  const found = await call(reader, 'search', { query: 'affordable exam preparation for IIT aspirants' })
  assert.equal(found.isError, false, found.text)
  const doc = ((found.structured?.results ?? []) as Hit[]).find((r) => r.title.startsWith('Tier-2 families find JEE coaching too expensive'))
  assert.ok(doc, `the brain document is missing from ${found.text}`)
  assert.match(doc.id, /^brain:[0-9a-f-]{36}$/)
  assert.equal(doc.url, 'https://example.com/research/coaching-costs')

  const read = await call(reader, 'fetch', { id: doc.id })
  assert.equal(read.isError, false, read.text)
  assert.deepEqual(JSON.parse(read.text), read.structured)
  assert.match(String(read.structured?.text), /engineering entrance coaching costs too much/)
  assert.equal(((read.structured?.metadata ?? {}) as Record<string, string>).external_id, BRAIN_ID)
})

test('fetch returns a record in full, and refuses unknown, malformed and hidden ids', async () => {
  const read = await call(reader, 'fetch', { id: `hooks:${hookId}` })
  assert.equal(read.isError, false, read.text)
  assert.equal(read.structured?.title, `${TITLE} ${MARKER} hook (Hook)`)
  assert.equal(read.structured?.url, `${consoleBase()}/hooks/${hookId}`)
  assert.match(String(read.structured?.text), /^Hook in kareernxt: /)
  assert.match(String(read.structured?.text), new RegExp(`LinkedIn Posts via hook_id: ${TITLE} post`))
  const metadata = (read.structured?.metadata ?? {}) as Record<string, string>
  assert.deepEqual(metadata, { kind: 'Hook', project: 'kareernxt', section: 'hooks', status: 'Testing', updated_at: metadata.updated_at })
  assert.match(metadata.updated_at ?? '', /^\d{4}-\d{2}-\d{2}T/)

  for (const [id, reason] of [
    ['hooks:00000000-0000-4000-8000-000000000000', /^Nothing found/],
    ['nonsense', /is not an id from search/],
    [`prospects:${prospectId}`, /^Nothing found/],
  ] as const) {
    const refused = await call(reader, 'fetch', { id })
    assert.equal(refused.isError, true, id)
    assert.match(refused.text, reason, id)
  }
  const withProspects = await call(full, 'fetch', { id: `prospects:${prospectId}` })
  assert.equal(withProspects.isError, false, withProspects.text)
})

test('workflow prompts follow the token: the review for read tokens, all five for write tokens', async () => {
  assert.deepEqual((await reader.listPrompts()).prompts.map((p) => p.name), ['weekly-review'])
  const review = await reader.getPrompt({ name: 'weekly-review', arguments: { project: 'kareernxt' } })
  assert.match(JSON.stringify(review.messages), /read-only: list the changes you suggest/)

  const names = (await writer.listPrompts()).prompts.map((p) => p.name).sort()
  assert.deepEqual(names, ['log-metrics', 'plan-campaign', 'post-from-hook', 'repurpose-case-study', 'weekly-review'])
  const plan = await writer.getPrompt({ name: 'plan-campaign', arguments: { goal: '200 parent leads in March' } })
  const text = (plan.messages[0]?.content as { text?: string } | undefined)?.text ?? ''
  assert.match(text, /^Plan a new Marketing OS campaign/)
  assert.match(text, /Goal: 200 parent leads in March/)
})
