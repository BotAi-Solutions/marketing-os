// Live tests for files over HTTP with MCP tokens as the kareernxt bot: upload from base64 and from a link, signed links, replace, stale edits, removal and refusals; cleans up records and stored files.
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
const TITLE = `MCP file test ${RUN}`
const config = readSupabaseConfig()

// A real 1×1 PNG and a minimal one-page PDF.
const PNG_BASE64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='
const PDF = '%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n'

type Call = { text: string; isError: boolean }

let server: Awaited<ReturnType<typeof serveNode>>
let db: SupabaseClient
let projectId: string
const clients: Client[] = []
let reader: Client
let writer: Client

async function connectWith(scope: 'read' | 'write'): Promise<Client> {
  const token = `bmcp_${randomBytes(32).toString('base64url')}`
  const { error } = await db.from('mcp_tokens').insert({
    name: `${TITLE} ${scope}`,
    token_prefix: token.slice(0, 9),
    token_hash: createHash('sha256').update(token).digest('hex'),
    expires_at: new Date(Date.now() + 86_400_000).toISOString(),
    scope,
  })
  if (error) throw error
  const client = new Client({ name: 'files-live-test', version: '0.0.0' })
  await client.connect(new StreamableHTTPClientTransport(new URL(`${server.url}/mcp`), { requestInit: { headers: { Authorization: `Bearer ${token}` } } }))
  clients.push(client)
  return client
}

async function call(client: Client, name: string, args: Record<string, unknown>): Promise<Call> {
  const result = (await client.callTool({ name, arguments: args })) as { content: { type: string; text?: string }[]; isError?: boolean }
  return { text: result.content.map((c) => c.text ?? '').join('\n'), isError: result.isError === true }
}

const idOf = (text: string) => /\(id ([0-9a-f-]{36})/.exec(text)?.[1] ?? assert.fail(`no id in:\n${text}`)
const updatedAtOf = (text: string) => /updated_at: (\S+)/.exec(text)?.[1] ?? assert.fail(`no updated_at in:\n${text}`)
const linkOf = (text: string) => /^(https:\/\/\S+)$/m.exec(text)?.[1] ?? assert.fail(`no link in:\n${text}`)
const storedPath = async (id: string) => ((await db.from('assets').select('file').eq('id', id).single()).data?.file as { path: string } | null)?.path ?? null
const exists = async (path: string) => !(await db.storage.from('assets').createSignedUrl(path, 60)).error
const folderCount = async () => (await db.storage.from('assets').list(projectId, { limit: 1000 })).data?.length ?? 0

before(async () => {
  server = await serveNode(createHttpApp(config), 0)
  db = createClient(config.supabaseUrl, config.publishableKey, { auth: { persistSession: false, autoRefreshToken: false } })
  const { error } = await db.auth.signInWithPassword({ email: process.env.BRAIN_BOT_KAREERNXT_EMAIL ?? '', password: process.env.BRAIN_BOT_KAREERNXT_PASSWORD ?? '' })
  if (error) throw error
  projectId = ((await db.from('projects').select('id').eq('slug', 'kareernxt').single()).data as { id: string }).id
  ;[reader, writer] = await Promise.all([connectWith('read'), connectWith('write')])
})

after(async () => {
  for (const client of clients) await client.close().catch(() => {})
  const { data } = await db.from('assets').select('id, file').like('title', `${TITLE}%`)
  const paths = (data ?? []).flatMap((r) => ((r.file as { path?: string } | null)?.path ? [(r.file as { path: string }).path] : []))
  if (paths.length) await db.storage.from('assets').remove(paths)
  await db.from('assets').delete().like('title', `${TITLE}%`)
  await db.from('mcp_tokens').delete().like('name', `${TITLE}%`)
  await new Promise((resolve) => server?.close(resolve))
})

let logoId: string
let logoLink: string

test('read tokens can link to files but not upload; write tokens can do both', async () => {
  const readTools = (await reader.listTools()).tools.map((t) => t.name)
  assert.ok(readTools.includes('marketing_get_file_link'))
  assert.ok(!readTools.includes('marketing_upload_file'))
  const upload = (await writer.listTools()).tools.find((t) => t.name === 'marketing_upload_file')
  assert.equal(upload?.annotations?.openWorldHint, true)
})

test('a small file uploads as base64 and becomes a new asset with defaults from its type', async () => {
  const result = await call(writer, 'marketing_upload_file', {
    content_base64: `data:image/png;base64,${PNG_BASE64}`,
    file_name: 'brand-logo',
    title: `${TITLE} logo`,
    values: { source: 'Original', usage_rights: 'Public OK' },
  })
  assert.equal(result.isError, false, result.text)
  assert.match(result.text, /^Uploaded brand-logo\.png \(PNG · 70 B · 1×1\) to kareernxt as a new Asset:/)
  assert.match(result.text, /asset_type: Image/)
  assert.match(result.text, /usage_rights: Public OK/)
  assert.match(result.text, /file: brand-logo\.png \(PNG · 70 B · 1×1\)/)
  logoId = idOf(result.text)
  assert.match((await storedPath(logoId)) ?? '', new RegExp(`^${projectId}/[0-9a-f-]{36}/brand-logo\\.png$`))

  const record = await call(reader, 'marketing_get_record', { section: 'assets', id: logoId })
  assert.match(record.text, /file: brand-logo\.png \(PNG · 70 B · 1×1\); marketing_get_file_link gives a link to it/)
})

test('a file link opens the stored bytes, and a download link names the file', async () => {
  const view = await call(reader, 'marketing_get_file_link', { id: logoId })
  assert.equal(view.isError, false, view.text)
  assert.match(view.text, new RegExp(`^Asset "${TITLE} logo" in kareernxt: brand-logo\\.png \\(PNG`))
  logoLink = linkOf(view.text)
  const response = await fetch(logoLink)
  assert.equal(response.status, 200)
  assert.equal(response.headers.get('content-type'), 'image/png')
  assert.deepEqual(Buffer.from(await response.arrayBuffer()), Buffer.from(PNG_BASE64, 'base64'))

  const download = await call(reader, 'marketing_get_file_link', { id: logoId, download: true })
  const saved = await fetch(linkOf(download.text))
  assert.match(saved.headers.get('content-disposition') ?? '', /attachment; filename="?brand-logo\.png/)
})

test('a file uploads from a public https link', async () => {
  const result = await call(writer, 'marketing_upload_file', { url: logoLink, title: `${TITLE} from link`, values: { tags: ['brand'] } })
  assert.equal(result.isError, false, result.text)
  assert.match(result.text, /^Uploaded brand-logo\.png \(PNG · 70 B · 1×1\) to kareernxt as a new Asset:/)
  assert.match(result.text, /tags: Brand/)
})

test("replacing a file swaps it on the record, deletes the old one, and refuses stale edits without leaving uploads behind", async () => {
  const read = await call(writer, 'marketing_get_record', { section: 'assets', id: logoId })
  const seen = updatedAtOf(read.text)
  const oldPath = (await storedPath(logoId)) as string

  const replaced = await call(writer, 'marketing_upload_file', {
    record_id: logoId,
    content_base64: Buffer.from(PDF).toString('base64'),
    file_name: 'brand deck.pdf',
    values: { asset_type: 'Deck/PDF' },
    last_seen_updated_at: seen,
  })
  assert.equal(replaced.isError, false, replaced.text)
  assert.match(replaced.text, /^Uploaded brand deck\.pdf \(PDF · \d+ B\) to kareernxt and put it on this Asset, replacing brand-logo\.png:/)
  assert.match(replaced.text, /asset_type: Deck\/PDF/)
  assert.equal(await exists(oldPath), false, 'the replaced file is still stored')
  assert.match((await storedPath(logoId)) ?? '', /brand-deck\.pdf$/)

  const folders = await folderCount()
  const stale = await call(writer, 'marketing_upload_file', { record_id: logoId, content_base64: PNG_BASE64, file_name: 'late.png', last_seen_updated_at: seen })
  assert.equal(stale.isError, true)
  assert.match(stale.text, /^Nothing was changed: this Asset was edited at/)
  assert.equal(await folderCount(), folders, 'the refused upload was left in storage')
  assert.match((await storedPath(logoId)) ?? '', /brand-deck\.pdf$/)
})

test('uploads are refused for private links and wrong types, saving nothing', async () => {
  const folders = await folderCount()
  const privateLink = await call(writer, 'marketing_upload_file', { url: 'https://localtest.me/logo.png', title: `${TITLE} never 1` })
  assert.equal(privateLink.isError, true)
  assert.match(privateLink.text, /private or reserved address/)
  const text = await call(writer, 'marketing_upload_file', { content_base64: Buffer.from('just text').toString('base64'), file_name: 'fake.png', title: `${TITLE} never 2` })
  assert.equal(text.isError, true)
  assert.match(text.text, /^Nothing was uploaded. The file isn't an accepted type/)
  const none = await db.from('assets').select('id', { count: 'exact', head: true }).like('title', `${TITLE} never%`)
  assert.equal(none.count, 0)
  assert.equal(await folderCount(), folders)
})

test('null removes a file from a record, and deleting a record deletes its file', async () => {
  const listed = await call(writer, 'marketing_list_records', { section: 'assets', search: `${TITLE} from link` })
  const linkedId = idOf(listed.text)
  const linkedPath = (await storedPath(linkedId)) as string

  const deckPath = (await storedPath(logoId)) as string
  const cleared = await call(writer, 'marketing_update_record', { section: 'assets', id: logoId, values: { file: null } })
  assert.equal(cleared.isError, false, cleared.text)
  assert.doesNotMatch(cleared.text, /file:/)
  assert.equal(await storedPath(logoId), null)
  assert.equal(await exists(deckPath), false, 'the removed file is still stored')
  const noFile = await call(reader, 'marketing_get_file_link', { id: logoId })
  assert.equal(noFile.isError, true)
  assert.match(noFile.text, new RegExp(`Asset "${TITLE} logo" has no file. Attach one with marketing_upload_file`))

  const deleted = await call(writer, 'marketing_delete_record', { section: 'assets', id: linkedId, confirm_title: `${TITLE} from link` })
  assert.equal(deleted.isError, false, deleted.text)
  assert.match(deleted.text, /Its file was deleted from storage/)
  assert.equal(await exists(linkedPath), false)
})
