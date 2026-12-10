// Live test of the deployable bundle: builds dist/vercel.mjs, serves its default export the way Vercel would, and calls a tool through it.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import path from 'node:path'
import { after, before, test } from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client'
import { createClient } from '@supabase/supabase-js'
import { loadEnvFile } from '../../src/config.ts'
import type { HttpApp } from '../../src/http.ts'
import { serveNode } from '../../src/node-http.ts'

loadEnvFile()
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')

let server: Awaited<ReturnType<typeof serveNode>>
let client: Client

before(async () => {
  execFileSync(process.execPath, [path.join(ROOT, 'scripts/build.mjs')], { stdio: 'pipe' })
  // Imported through the console's api/mcp.js, the file Vercel serves, so its re-export is covered too.
  const { default: handler } = (await import(pathToFileURL(path.join(ROOT, '../api/mcp.js')).href)) as { default: HttpApp }
  server = await serveNode(handler, 0)

  const db = createClient(process.env.SUPABASE_URL ?? '', process.env.SUPABASE_PUBLISHABLE_KEY ?? '', { auth: { persistSession: false, autoRefreshToken: false } })
  const { data, error } = await db.auth.signInWithPassword({ email: process.env.BRAIN_BOT_BOTAI_SERVICES_EMAIL ?? '', password: process.env.BRAIN_BOT_BOTAI_SERVICES_PASSWORD ?? '' })
  if (error || !data.session) throw error ?? new Error('no session')
  client = new Client({ name: 'bundle-test', version: '0.0.0' })
  await client.connect(new StreamableHTTPClientTransport(new URL(`${server.url}/mcp`), { requestInit: { headers: { Authorization: `Bearer ${data.session.access_token}` } } }))
})

after(async () => {
  await client?.close()
  await new Promise((resolve) => server?.close(resolve))
})

test('the bundle serves health and the info page', async () => {
  const health = (await (await fetch(`${server.url}/health`)).json()) as { ok: boolean }
  assert.equal(health.ok, true)
  const info = (await (await fetch(`${server.url}/api/mcp?route=info`)).json()) as { name: string }
  assert.equal(info.name, 'second-brain')
})

test('the bundle answers tool calls as the signed-in bot', async () => {
  const result = (await client.callTool({ name: 'list_projects', arguments: {} })) as { content: { text?: string }[]; isError?: boolean }
  assert.notEqual(result.isError, true)
  assert.match(result.content[0]?.text ?? '', /- botai-services: BotAI Services/)
})
