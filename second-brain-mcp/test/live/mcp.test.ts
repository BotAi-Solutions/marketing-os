// Live end-to-end tests: drives the real server over stdio as Claude Code would, against Supabase as both bots, then cleans up.
import assert from 'node:assert/strict'
import path from 'node:path'
import { after, before, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { Client } from '@modelcontextprotocol/client'
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { loadEnvFile } from '../../src/config.ts'

loadEnvFile()
const SERVER = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../src/index.ts')
const RUN = Math.random().toString(36).slice(2, 8)
const TOKEN = `zephyrquill${RUN}`
const DOC_ID = `mcp-live-test:${RUN}`
const TITLE = `MCP live test ${RUN}`

type Call = { text: string; isError: boolean }
const clients: Client[] = []

async function connect(projects: string): Promise<Client> {
  const client = new Client({ name: 'live-test', version: '0.0.0' })
  const env = { ...process.env, SECOND_BRAIN_PROJECTS: projects } as Record<string, string>
  const transport = new StdioClientTransport({ command: process.execPath, args: [SERVER], env, stderr: 'pipe' })
  let log = ''
  transport.stderr?.on('data', (chunk: Buffer) => (log += chunk.toString()))
  try {
    await client.connect(transport)
  } catch (error) {
    // Surfaces why the server process died (bad settings, syntax errors) instead of a bare "Connection closed".
    throw new Error(`The server for '${projects}' did not start: ${(error as Error).message}\n${log}`)
  }
  clients.push(client)
  return client
}

async function call(client: Client, name: string, args: Record<string, unknown>): Promise<Call> {
  const result = (await client.callTool({ name, arguments: args })) as { content: { type: string; text?: string }[]; isError?: boolean }
  return { text: result.content.map((c) => c.text ?? '').join('\n'), isError: result.isError === true }
}

const idsIn = (text: string) => [...text.matchAll(/\bid ([0-9a-f-]{36})/g)].map((m) => m[1] as string)

// A direct, RLS-scoped client per bot, used only to clean up what the tests created.
async function botDb(slug: 'kareernxt' | 'botai-services'): Promise<SupabaseClient> {
  const key = slug.toUpperCase().replaceAll('-', '_')
  const db = createClient(process.env.SUPABASE_URL ?? '', process.env.SUPABASE_PUBLISHABLE_KEY ?? '', { auth: { persistSession: false, autoRefreshToken: false } })
  const { error } = await db.auth.signInWithPassword({ email: process.env[`BRAIN_BOT_${key}_EMAIL`] ?? '', password: process.env[`BRAIN_BOT_${key}_PASSWORD`] ?? '' })
  if (error) throw error
  return db
}

let kareer: Client
let botai: Client

before(async () => {
  kareer = await connect('kareernxt')
  botai = await connect('botai-services')
})

after(async () => {
  for (const slug of ['kareernxt', 'botai-services'] as const) {
    const db = await botDb(slug)
    await db.from('hooks').delete().like('title', `${TITLE}%`)
    await db.from('pillars_icps').delete().like('title', `${TITLE}%`)
    await db.from('brain_documents').delete().like('external_id', `mcp-live-test:${RUN}%`)
  }
  await Promise.all(clients.map((c) => c.close()))
})

test('the local server offers the read tools plus the write tools', async () => {
  const { tools } = await kareer.listTools()
  assert.deepEqual(tools.map((t) => t.name).sort(), [
    'brain_search',
    'brain_upsert',
    'list_projects',
    'marketing_create_record',
    'marketing_create_records',
    'marketing_dashboard',
    'marketing_delete_record',
    'marketing_describe_section',
    'marketing_get_file_link',
    'marketing_get_record',
    'marketing_list_records',
    'marketing_list_sections',
    'marketing_update_record',
    'marketing_upload_file',
  ])
})

test('list_projects shows only the projects configured for the repo', async () => {
  const listed = await call(kareer, 'list_projects', {})
  assert.equal(listed.isError, false, listed.text)
  assert.match(listed.text, /- kareernxt: /)
  assert.doesNotMatch(listed.text, /botai-services/)
})

test('brain_upsert saves a document and brain_search finds it', async () => {
  const saved = await call(kareer, 'brain_upsert', {
    source: 'product',
    doc_type: 'feature_brief',
    external_id: DOC_ID,
    title: `${TITLE} brief`,
    content: `The ${TOKEN} feature compares colleges side by side for parents.`,
    metadata: { repo: 'live-test' },
  })
  assert.equal(saved.isError, false, saved.text)
  assert.match(saved.text, new RegExp(`Saved product/feature_brief '${DOC_ID}' in kareernxt`))

  const found = await call(kareer, 'brain_search', { query: TOKEN })
  assert.equal(found.isError, false, found.text)
  assert.match(found.text, /1 result\b/)
  assert.match(found.text, new RegExp(`external_id: ${DOC_ID}`))
  assert.match(found.text, /compares colleges side by side/)
})

test('a mismatched source and doc_type is refused before saving', async () => {
  const bad = await call(kareer, 'brain_upsert', { source: 'product', doc_type: 'hook', external_id: `${DOC_ID}-bad`, title: 't', content: 'c' })
  assert.equal(bad.isError, true)
  assert.match(bad.text, /does not belong to source 'product'/)
})

test("another project's session cannot see or name kareernxt", async () => {
  const search = await call(botai, 'brain_search', { query: TOKEN })
  assert.equal(search.isError, false, search.text)
  assert.match(search.text, /0 results/)
  const named = await call(botai, 'brain_search', { query: TOKEN, project: 'kareernxt' })
  assert.equal(named.isError, true, 'a repo cannot reach a project it is not configured for')
})

test('records: describe, create with links, list with linked titles', async () => {
  const guide = await call(kareer, 'marketing_describe_section', { section: 'hooks' })
  assert.match(guide.text, /pillars: list of Pillar & ICP ids|pillars: list of .* ids \(section 'pillars'\)/)

  const pillar = await call(kareer, 'marketing_create_record', { section: 'pillars', title: `${TITLE} pillar` })
  assert.equal(pillar.isError, false, pillar.text)
  const [pillarId] = idsIn(pillar.text)
  assert.ok(pillarId)

  const hook = await call(kareer, 'marketing_create_record', { section: 'hooks', title: `${TITLE} hook`, values: { status: 'testing', pillars: [pillarId] } })
  assert.equal(hook.isError, false, hook.text)
  assert.match(hook.text, /Status: Testing/)
  assert.match(hook.text, new RegExp(`pillars: ${TITLE} pillar \\(${pillarId}\\)`))
  assert.match(hook.text, /open: http:\/\/localhost:5174\/hooks\//)

  const listed = await call(kareer, 'marketing_list_records', { section: 'hooks', search: TITLE })
  assert.match(listed.text, /showing all 1,/)
  assert.match(listed.text, new RegExp(`pillars: ${TITLE} pillar`))

  const full = await call(kareer, 'marketing_get_record', { section: 'pillars', id: pillarId })
  assert.equal(full.isError, false, full.text)
  assert.match(full.text, new RegExp(`Hooks via pillars: ${TITLE} hook \\(`))
})

test('bad values are all reported and nothing is written', async () => {
  const bad = await call(kareer, 'marketing_create_record', { section: 'hooks', title: `${TITLE} bad`, values: { status: 'Shipped', colour: 'blue' } })
  assert.equal(bad.isError, true)
  assert.match(bad.text, /status: must be one of/)
  assert.match(bad.text, /colour: not a field of Hooks/)
  const listed = await call(kareer, 'marketing_list_records', { section: 'hooks', search: `${TITLE} bad` })
  assert.match(listed.text, /^No Hooks in kareernxt/)
})

test("a kareernxt record cannot link to a botai-services record", async () => {
  const other = await call(botai, 'marketing_create_record', { section: 'pillars', title: `${TITLE} botai pillar` })
  assert.equal(other.isError, false, other.text)
  const [otherId] = idsIn(other.text)
  const crossed = await call(kareer, 'marketing_create_record', { section: 'hooks', title: `${TITLE} crossed`, values: { pillars: [otherId] } })
  assert.equal(crossed.isError, true)
  assert.match(crossed.text, /No Pillar.* with id .* in kareernxt/)
})

test('status filters use the section\'s own statuses', async () => {
  const bad = await call(kareer, 'marketing_list_records', { section: 'hooks', status: 'Viral' })
  assert.equal(bad.isError, true)
  assert.match(bad.text, /Hooks have these statuses:/)
})
