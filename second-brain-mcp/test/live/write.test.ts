// Live tests for writing over HTTP with MCP tokens as the kareernxt bot: token permissions, linked batch create, update with conflicts, delete, prospects and the dashboard; cleans up after.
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
const TITLE = `MCP write test ${RUN}`
const config = readSupabaseConfig()

type Call = { text: string; isError: boolean }

let server: Awaited<ReturnType<typeof serveNode>>
let db: SupabaseClient
const clients: Client[] = []

// Creates a token the way the console does, with the given permissions, and connects a client with it.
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
  const client = new Client({ name: 'write-live-test', version: '0.0.0' })
  await client.connect(new StreamableHTTPClientTransport(new URL(`${server.url}/mcp`), { requestInit: { headers: { Authorization: `Bearer ${token}` } } }))
  clients.push(client)
  return client
}

async function call(client: Client, name: string, args: Record<string, unknown>): Promise<Call> {
  const result = (await client.callTool({ name, arguments: args })) as { content: { type: string; text?: string }[]; isError?: boolean }
  return { text: result.content.map((c) => c.text ?? '').join('\n'), isError: result.isError === true }
}

const idOf = (text: string, title: string) => {
  const match = new RegExp(`- ${title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} \\(id ([0-9a-f-]{36})`).exec(text)
  assert.ok(match, `no id for "${title}" in:\n${text}`)
  return match[1] as string
}
const updatedAtOf = (text: string) => /updated_at: (\S+)/.exec(text)?.[1] ?? assert.fail(`no updated_at in:\n${text}`)

let reader: Client
let writer: Client
let full: Client

before(async () => {
  server = await serveNode(createHttpApp(config), 0)
  db = createClient(config.supabaseUrl, config.publishableKey, { auth: { persistSession: false, autoRefreshToken: false } })
  const { error } = await db.auth.signInWithPassword({ email: process.env.BRAIN_BOT_KAREERNXT_EMAIL ?? '', password: process.env.BRAIN_BOT_KAREERNXT_PASSWORD ?? '' })
  if (error) throw error
  ;[reader, writer, full] = await Promise.all([connectWith('read'), connectWith('write'), connectWith('write', true)])
})

after(async () => {
  for (const client of clients) await client.close().catch(() => {})
  for (const section of ALL_SECTIONS) await db.from(section.table).delete().like('title', `${TITLE}%`)
  await db.from('mcp_tokens').delete().like('name', `${TITLE}%`)
  await new Promise((resolve) => server?.close(resolve))
})

const WRITE_TOOLS = ['brain_upsert', 'marketing_create_record', 'marketing_create_records', 'marketing_delete_record', 'marketing_update_record', 'marketing_upload_file']

test('a read-only token gets no write tools; a write token gets all of them', async () => {
  const readTools = (await reader.listTools()).tools.map((t) => t.name)
  assert.equal(readTools.filter((t) => WRITE_TOOLS.includes(t)).length, 0)
  assert.ok(readTools.includes('marketing_dashboard'))
  const writeTools = (await writer.listTools()).tools.map((t) => t.name)
  for (const tool of WRITE_TOOLS) assert.ok(writeTools.includes(tool), tool)
  const deleteTool = (await writer.listTools()).tools.find((t) => t.name === 'marketing_delete_record')
  assert.equal(deleteTool?.annotations?.destructiveHint, true)
})

test('prospects stay hidden unless the token includes them', async () => {
  const sections = await call(writer, 'marketing_list_sections', {})
  assert.doesNotMatch(sections.text, /prospects/)
  const refused = await call(writer, 'marketing_create_record', { section: 'prospects', title: `${TITLE} prospect` })
  assert.equal(refused.isError, true)

  const withProspects = await call(full, 'marketing_list_sections', {})
  assert.match(withProspects.text, /- prospects: Prospects/)
  const created = await call(full, 'marketing_create_record', {
    section: 'prospects',
    title: `${TITLE} prospect`,
    values: { contact_name: 'Test Person', email: 'test.person@example.com' },
  })
  assert.equal(created.isError, false, created.text)
  assert.match(created.text, /email: test\.person@example\.com/)
})

test('a linked batch is created in one call, with @refs between new records', async () => {
  const result = await call(writer, 'marketing_create_records', {
    records: [
      { ref: 'post', section: 'linkedin-posts', title: `${TITLE} post`, values: { campaign_id: '@camp', hook_id: '@h1', pillars: ['@p1'], body: 'Body text' } },
      { ref: 'camp', section: 'campaigns', title: `${TITLE} campaign` },
      { ref: 'p1', section: 'pillars', title: `${TITLE} pillar` },
      { ref: 'h1', section: 'hooks', title: `${TITLE} hook 1`, values: { pillars: ['@p1'] } },
      { section: 'hooks', title: `${TITLE} hook 2`, values: { pillars: ['@p1'], status: 'testing' } },
    ],
  })
  assert.equal(result.isError, false, result.text)
  assert.match(result.text, /^Created 5 records in kareernxt/)
  assert.match(result.text, new RegExp(`campaign_id: ${TITLE} campaign \\(`))
  assert.match(result.text, new RegExp(`hook_id: ${TITLE} hook 1 \\(`))

  const pillar = await call(writer, 'marketing_get_record', { section: 'pillars', id: idOf(result.text, `${TITLE} pillar`) })
  assert.match(pillar.text, new RegExp(`Hooks via pillars: .*${TITLE} hook 1`))
  assert.match(pillar.text, new RegExp(`Hooks via pillars: .*${TITLE} hook 2`))
  assert.match(pillar.text, new RegExp(`LinkedIn Posts via pillars: ${TITLE} post`))
})

test('a batch with any problem saves nothing', async () => {
  const before = await db.from('hooks').select('id', { count: 'exact', head: true }).like('title', `${TITLE}%`)
  const bad = await call(writer, 'marketing_create_records', {
    records: [
      { section: 'hooks', title: `${TITLE} never 1` },
      { section: 'hooks', title: `${TITLE} never 2`, values: { status: 'Shipped' } },
    ],
  })
  assert.equal(bad.isError, true)
  assert.match(bad.text, /^Nothing was saved/)
  assert.match(bad.text, /Record 2 .*status: must be one of/)
  const afterCount = await db.from('hooks').select('id', { count: 'exact', head: true }).like('title', `${TITLE}%`)
  assert.equal(afterCount.count, before.count)
})

test('update changes fields, status and links, recalculates formulas, and refuses stale edits', async () => {
  const listed = await call(writer, 'marketing_list_records', { section: 'linkedin-posts', search: TITLE })
  const postId = idOf(listed.text, `${TITLE} post`)
  const read = await call(writer, 'marketing_get_record', { section: 'linkedin-posts', id: postId })
  const seen = updatedAtOf(read.text)

  const hooks = await call(writer, 'marketing_list_records', { section: 'hooks', search: TITLE })
  const hook2 = idOf(hooks.text, `${TITLE} hook 2`)
  const pillars = await call(writer, 'marketing_list_records', { section: 'pillars', search: TITLE })
  const pillarId = idOf(pillars.text, `${TITLE} pillar`)

  const updated = await call(writer, 'marketing_update_record', {
    section: 'linkedin-posts',
    id: postId,
    title: `${TITLE} post v2`,
    values: { status: 'published', hook_id: hook2, impressions: 1000, reactions: 40, comments: 8, reposts: 2 },
    remove_links: { pillars: [pillarId] },
    last_seen_updated_at: seen,
  })
  assert.equal(updated.isError, false, updated.text)
  assert.match(updated.text, new RegExp(`- ${TITLE} post v2 \\(id ${postId}, Status: Published`))
  assert.match(updated.text, new RegExp(`hook_id: ${TITLE} hook 2`))
  assert.match(updated.text, /engagement_rate: \d/)
  assert.doesNotMatch(updated.text, /pillars:/)

  const stale = await call(writer, 'marketing_update_record', { section: 'linkedin-posts', id: postId, values: { cta: 'Too late' }, last_seen_updated_at: seen })
  assert.equal(stale.isError, true)
  assert.match(stale.text, /^Nothing was changed: this LinkedIn Post was edited at/)

  const relinked = await call(writer, 'marketing_update_record', { section: 'linkedin-posts', id: postId, add_links: { pillars: [pillarId] }, last_seen_updated_at: updatedAtOf(updated.text) })
  assert.equal(relinked.isError, false, relinked.text)
  assert.match(relinked.text, new RegExp(`pillars: ${TITLE} pillar`))

  const cleared = await call(writer, 'marketing_update_record', { section: 'linkedin-posts', id: postId, values: { status: null } })
  assert.equal(cleared.isError, true)
  assert.match(cleared.text, /status: can't be empty/)
})

test('delete needs the exact title, clears links to the record, and is gone afterwards', async () => {
  const campaigns = await call(writer, 'marketing_list_records', { section: 'campaigns', search: TITLE })
  const campaignId = idOf(campaigns.text, `${TITLE} campaign`)

  const wrong = await call(writer, 'marketing_delete_record', { section: 'campaigns', id: campaignId, confirm_title: 'Some other campaign' })
  assert.equal(wrong.isError, true)
  assert.match(wrong.text, new RegExp(`^Nothing was deleted: confirm_title doesn't match. This Campaign is titled "${TITLE} campaign"`))

  const deleted = await call(writer, 'marketing_delete_record', { section: 'campaigns', id: campaignId, confirm_title: `  ${TITLE.toUpperCase()} CAMPAIGN ` })
  assert.equal(deleted.isError, false, deleted.text)
  assert.match(deleted.text, /^Deleted Campaign/)
  assert.match(deleted.text, /1 LinkedIn Post no longer links to it through campaign_id/)

  const gone = await call(writer, 'marketing_get_record', { section: 'campaigns', id: campaignId })
  assert.equal(gone.isError, true)
  const posts = await call(writer, 'marketing_list_records', { section: 'linkedin-posts', search: TITLE })
  assert.doesNotMatch(posts.text, /campaign_id:/)
})

test('the dashboard reflects the records, as in the console', async () => {
  const dash = await call(writer, 'marketing_dashboard', {})
  assert.equal(dash.isError, false, dash.text)
  assert.match(dash.text, /^Marketing OS dashboard for kareernxt/)
  assert.match(dash.text, /- Active campaigns: \d+ \(Status is Active\)/)
  assert.match(dash.text, /Last 30 days/)
  assert.match(dash.text, /Set-up checklist: \d+ of 12/)
  assert.match(dash.text, /- Hooks \(hooks\): \d+ records?.*Testing/)
  assert.doesNotMatch(dash.text, /Prospects/)
  assert.match((await call(full, 'marketing_dashboard', {})).text, /- Prospects \(prospects\): \d+ record/)
})
