// Live tests for the remote face: a real MCP client over Streamable HTTP, signed in as the kareernxt bot, against the live project; cleans up after.
import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { Client } from '@modelcontextprotocol/client'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/client'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { loadEnvFile, readSupabaseConfig } from '../../src/config.ts'
import { createHttpApp } from '../../src/http.ts'
import { serveNode } from '../../src/node-http.ts'
import { createRecords } from '../../src/writes.ts'
import type { Project } from '../../src/workspace.ts'

const createRecord = async (db: SupabaseClient, project: Project, section: string, title: string, values: Record<string, unknown>) =>
  (await createRecords(db, project, [{ section, title, values }]))[0]!

loadEnvFile()
const RUN = Math.random().toString(36).slice(2, 8)
const TITLE = `MCP http test ${RUN}`

type Call = { text: string; isError: boolean }
type Bot = { db: SupabaseClient; token: string; project: Project }

async function signIn(slug: 'kareernxt' | 'botai-services'): Promise<Bot> {
  const key = slug.toUpperCase().replaceAll('-', '_')
  const db = createClient(process.env.SUPABASE_URL ?? '', process.env.SUPABASE_PUBLISHABLE_KEY ?? '', { auth: { persistSession: false, autoRefreshToken: false } })
  const { data, error } = await db.auth.signInWithPassword({ email: process.env[`BRAIN_BOT_${key}_EMAIL`] ?? '', password: process.env[`BRAIN_BOT_${key}_PASSWORD`] ?? '' })
  if (error || !data.session) throw error ?? new Error('no session')
  const { data: project, error: projectError } = await db.from('projects').select('id, slug, name').eq('slug', slug).single()
  if (projectError) throw projectError
  return { db, token: data.session.access_token, project: project as Project }
}

async function connect(url: string, token: string): Promise<Client> {
  const client = new Client({ name: 'http-live-test', version: '0.0.0' })
  await client.connect(new StreamableHTTPClientTransport(new URL(`${url}/mcp`), { requestInit: { headers: { Authorization: `Bearer ${token}` } } }))
  return client
}

async function call(client: Client, name: string, args: Record<string, unknown>): Promise<Call> {
  const result = (await client.callTool({ name, arguments: args })) as { content: { type: string; text?: string }[]; isError?: boolean }
  return { text: result.content.map((c) => c.text ?? '').join('\n'), isError: result.isError === true }
}

let server: Awaited<ReturnType<typeof serveNode>>
let kareer: Bot
let botai: Bot
let client: Client
const seeded: { pillar: string; hookA: string; hookB: string; foreign: string } = { pillar: '', hookA: '', hookB: '', foreign: '' }

before(async () => {
  server = await serveNode(createHttpApp(readSupabaseConfig()), 0)
  ;[kareer, botai] = await Promise.all([signIn('kareernxt'), signIn('botai-services')])
  const pillar = await createRecord(kareer.db, kareer.project, 'pillars', `${TITLE} pillar`, {})
  seeded.pillar = pillar.id
  seeded.hookA = (await createRecord(kareer.db, kareer.project, 'hooks', `${TITLE} hook A`, { status: 'Testing', pillars: [pillar.id] })).id
  seeded.hookB = (await createRecord(kareer.db, kareer.project, 'hooks', `${TITLE} hook B`, { pillars: [pillar.id] })).id
  seeded.foreign = (await createRecord(botai.db, botai.project, 'hooks', `${TITLE} botai hook`, {})).id
  client = await connect(server.url, kareer.token)
})

after(async () => {
  for (const bot of [kareer, botai]) {
    if (!bot) continue
    await bot.db.from('hooks').delete().like('title', `${TITLE}%`)
    await bot.db.from('pillars_icps').delete().like('title', `${TITLE}%`)
  }
  await client?.close()
  await new Promise((resolve) => server?.close(resolve))
})

test('a session token gets the read tools and no write tools', async () => {
  const { tools } = await client.listTools()
  assert.deepEqual(tools.map((t) => t.name).sort(), [
    'brain_search',
    'fetch',
    'list_projects',
    'marketing_dashboard',
    'marketing_describe_section',
    'marketing_get_file_link',
    'marketing_get_record',
    'marketing_list_records',
    'marketing_list_sections',
    'search',
  ])
  assert.ok(tools.every((t) => t.annotations?.readOnlyHint === true))
})

test('list_projects shows only the caller’s memberships', async () => {
  const listed = await call(client, 'list_projects', {})
  assert.equal(listed.isError, false, listed.text)
  assert.match(listed.text, /- kareernxt: KareerNXT \(editor\)/)
  assert.doesNotMatch(listed.text, /botai-services/)
})

test('with one membership the project can be left out; other projects are refused', async () => {
  const sections = await call(client, 'marketing_list_sections', {})
  assert.equal(sections.isError, false, sections.text)
  assert.match(sections.text, /sections in kareernxt/)
  assert.match(sections.text, /- hooks: Hooks, \d+ records\./)
  assert.doesNotMatch(sections.text, /prospects/)

  const other = await call(client, 'marketing_list_records', { section: 'hooks', project: 'botai-services' })
  assert.equal(other.isError, true)
  assert.match(other.text, /No project 'botai-services' for this account\. Its projects: kareernxt\./)
})

test('list_records pages with offset', async () => {
  const first = await call(client, 'marketing_list_records', { section: 'hooks', search: TITLE, limit: 1 })
  assert.equal(first.isError, false, first.text)
  assert.match(first.text, /showing 1-1 of 2/)
  assert.match(first.text, /1 more; continue with offset 1/)
  const second = await call(client, 'marketing_list_records', { section: 'hooks', search: TITLE, limit: 1, offset: 1 })
  assert.match(second.text, /showing 2-2 of 2/)
  const titles = [first.text, second.text].map((t) => (/- (MCP http test \w+ hook [AB]) /.exec(t) ?? [])[1])
  assert.deepEqual(titles.sort(), [`${TITLE} hook A`, `${TITLE} hook B`], 'two pages, two different hooks')
})

test('get_record shows every field, links by name, empty fields and backlinks', async () => {
  const hook = await call(client, 'marketing_get_record', { section: 'hooks', id: seeded.hookA })
  assert.equal(hook.isError, false, hook.text)
  assert.match(hook.text, new RegExp(`^Hook in kareernxt: ${TITLE} hook A`))
  assert.match(hook.text, /Status: Testing/)
  assert.match(hook.text, new RegExp(`pillars: ${TITLE} pillar \\(${seeded.pillar}\\)`))
  assert.match(hook.text, /\nEmpty: /)

  const pillar = await call(client, 'marketing_get_record', { section: 'pillars', id: seeded.pillar })
  assert.match(pillar.text, /Linked from:/)
  assert.match(pillar.text, new RegExp(`Hooks via pillars: .*${TITLE} hook A`))
  assert.match(pillar.text, new RegExp(`Hooks via pillars: .*${TITLE} hook B`))
})

test("another project's record is invisible, and bad ids say how to find good ones", async () => {
  const foreign = await call(client, 'marketing_get_record', { section: 'hooks', id: seeded.foreign })
  assert.equal(foreign.isError, true)
  assert.match(foreign.text, /No Hook with id .* in kareernxt/)
  const bad = await call(client, 'marketing_get_record', { section: 'hooks', id: 'abc' })
  assert.equal(bad.isError, true)
  assert.match(bad.text, /not a record id/)
})

test('brain_search runs as the caller through the brain function', async () => {
  const found = await call(client, 'brain_search', { query: 'college comparison for parents', limit: 2 })
  assert.equal(found.isError, false, found.text)
  assert.match(found.text, /^Second Brain search in kareernxt/)
})

test('a token with a tampered payload is refused', async () => {
  const [header, payload, signature] = kareer.token.split('.') as [string, string, string]
  const claims = JSON.parse(Buffer.from(payload, 'base64url').toString()) as Record<string, unknown>
  const forged = `${header}.${Buffer.from(JSON.stringify({ ...claims, sub: '00000000-0000-0000-0000-000000000000' })).toString('base64url')}.${signature}`
  const res = await fetch(`${server.url}/mcp`, {
    method: 'POST',
    headers: { authorization: `Bearer ${forged}`, 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
  })
  assert.equal(res.status, 401)
  assert.match(res.headers.get('www-authenticate') ?? '', /invalid_token/)
})
