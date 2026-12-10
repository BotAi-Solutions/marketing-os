// Unit tests for the remote face without network calls: routing, CORS, refusing requests without a valid token (header or URL), and picking a project.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createHttpApp } from '../../src/http.ts'
import { pickProject, type Membership } from '../../src/workspace.ts'

const app = createHttpApp({ supabaseUrl: 'https://abc.supabase.co', publishableKey: 'sb_publishable_test', consoleUrl: null })
const post = (headers: Record<string, string> = {}) =>
  app.fetch(new Request('http://localhost/mcp', { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: '{"jsonrpc":"2.0","id":1,"method":"tools/list"}' }))

test('the info and health pages answer without a token', async () => {
  const info = await app.fetch(new Request('http://localhost/'))
  assert.equal(info.status, 200)
  assert.equal(((await info.json()) as { mcp: string }).mcp, 'http://localhost/mcp')
  const health = await app.fetch(new Request('http://localhost/health'))
  assert.deepEqual(((await health.json()) as { ok: boolean }).ok, true)
})

test('Vercel route hints reach the right page', async () => {
  const health = await app.fetch(new Request('http://localhost/api/mcp?route=health'))
  assert.equal(health.status, 200)
  assert.equal(((await health.json()) as { ok: boolean }).ok, true)
})

test('unknown paths are 404', async () => {
  const res = await app.fetch(new Request('http://localhost/nope'))
  assert.equal(res.status, 404)
})

test('CORS preflight is answered and lets the Authorization header through', async () => {
  const res = await app.fetch(
    new Request('http://localhost/mcp', { method: 'OPTIONS', headers: { origin: 'https://chatgpt.com', 'access-control-request-headers': 'authorization, content-type' } }),
  )
  assert.equal(res.status, 204)
  assert.equal(res.headers.get('access-control-allow-origin'), '*')
  assert.match(res.headers.get('access-control-allow-headers') ?? '', /authorization/)
})

test('MCP requests without a token get a Bearer challenge', async () => {
  const res = await post()
  assert.equal(res.status, 401)
  assert.match(res.headers.get('www-authenticate') ?? '', /^Bearer /)
  assert.equal(res.headers.get('access-control-allow-origin'), '*')
})

test('a token that is not a JWT is refused as invalid_token', async () => {
  const res = await post({ authorization: 'Bearer not-a-jwt' })
  assert.equal(res.status, 401)
  assert.match(res.headers.get('www-authenticate') ?? '', /invalid_token/)
})

const postTo = (path: string) => app.fetch(new Request(`http://localhost${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' }))

test('a token in the URL is read from the path or from ?token=, at /mcp or /api/mcp', async () => {
  for (const path of ['/mcp/bmcp_short', '/api/mcp/bmcp_short/', '/api/mcp?token=bmcp_short']) {
    const res = await postTo(path)
    assert.equal(res.status, 401, path)
    assert.match(((await res.json()) as { error_description: string }).error_description, /not a complete MCP token/, path)
  }
})

test('only MCP tokens may go in the URL', async () => {
  const res = await postTo('/mcp/eyJhbGciOiJFUzI1NiJ9.e30.sig')
  assert.equal(res.status, 401)
  assert.match(((await res.json()) as { error_description: string }).error_description, /Only an MCP token may go in the URL/)
})

test('paths below the token are 404', async () => {
  const res = await postTo('/mcp/bmcp_x/more')
  assert.equal(res.status, 404)
})

const projects: Membership[] = [
  { id: '1', slug: 'botai-services', name: 'BotAI Services', role: 'editor' },
  { id: '2', slug: 'kareernxt', name: 'KareerNXT', role: 'owner' },
]

test('a named project must be one of the caller’s', () => {
  assert.equal(pickProject(projects, 'kareernxt').id, '2')
  assert.throws(() => pickProject(projects, 'acme'), /No project 'acme' for this account\. Its projects: botai-services, kareernxt\./)
})

test('leaving the project out works only with a single project', () => {
  assert.equal(pickProject([projects[1] as Membership], undefined).slug, 'kareernxt')
  assert.throws(() => pickProject(projects, undefined), /Name the project/)
  assert.throws(() => pickProject([], 'kareernxt'), /not a member of any project/)
})
