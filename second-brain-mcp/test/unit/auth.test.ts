// Unit tests for MCP token handling without network calls: format checks, how mcp-auth's answers map to OAuth errors, and which answers are remembered.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { OAuthError } from '@modelcontextprotocol/server'
import { createTokenVerifier } from '../../src/auth.ts'

const config = { supabaseUrl: 'https://abc.supabase.co', publishableKey: 'sb_publishable_test', consoleUrl: null }
const token = (c: string) => `bmcp_${c.repeat(43)}`

// A stand-in for mcp-auth that records each call and answers with the given status and body.
function service(status: number, body: unknown) {
  const calls: { url: string; init: RequestInit }[] = []
  const fetchImpl = (async (url: string, init: RequestInit) => {
    calls.push({ url, init })
    return Response.json(body, { status })
  }) as unknown as typeof fetch
  return { calls, verifier: createTokenVerifier(config, fetchImpl) }
}

const codeOf = async (promise: Promise<unknown>) => {
  try {
    await promise
  } catch (error) {
    assert.ok(error instanceof OAuthError)
    return { code: error.code, message: error.message }
  }
  assert.fail('expected a refusal')
}

test('a cut-off MCP token is refused without asking mcp-auth', async () => {
  const { calls, verifier } = service(200, {})
  const refused = await codeOf(verifier.verifyAccessToken('bmcp_short'))
  assert.equal(refused.code, 'invalid_token')
  assert.match(refused.message, /not a complete MCP token/)
  assert.equal(calls.length, 0)
})

test('mcp-auth is called with the publishable key and the token in the body', async () => {
  const { calls, verifier } = service(401, { error: 'This MCP token is not valid.' })
  await codeOf(verifier.verifyAccessToken(token('a')))
  assert.equal(calls[0]?.url, 'https://abc.supabase.co/functions/v1/mcp-auth/exchange')
  assert.equal(new Headers(calls[0]?.init.headers).get('apikey'), 'sb_publishable_test')
  assert.deepEqual(JSON.parse(String(calls[0]?.init.body)), { token: token('a') })
})

test('a revoked token is invalid_token and remembered briefly, so retries do not hit mcp-auth', async () => {
  const { calls, verifier } = service(401, { error: 'This MCP token is not valid. It may have been revoked or expired.' })
  for (let i = 0; i < 3; i++) {
    const refused = await codeOf(verifier.verifyAccessToken(token('b')))
    assert.equal(refused.code, 'invalid_token')
    assert.match(refused.message, /revoked or expired/)
  }
  assert.equal(calls.length, 1)
  await codeOf(verifier.verifyAccessToken(token('c')))
  assert.equal(calls.length, 2, 'another token is asked about separately')
})

test('a failing token service is server_error and is not remembered', async () => {
  const { calls, verifier } = service(503, { error: 'Supabase Auth is rate-limiting sign-ins; try again in a few minutes.' })
  const first = await codeOf(verifier.verifyAccessToken(token('d')))
  assert.equal(first.code, 'server_error')
  assert.match(first.message, /\(503\): Supabase Auth is rate-limiting/)
  await codeOf(verifier.verifyAccessToken(token('d')))
  assert.equal(calls.length, 2)
})

test('an unreachable token service is server_error', async () => {
  const verifier = createTokenVerifier(config, (async () => {
    throw new TypeError('fetch failed')
  }) as unknown as typeof fetch)
  const refused = await codeOf(verifier.verifyAccessToken(token('e')))
  assert.equal(refused.code, 'server_error')
  assert.match(refused.message, /Could not reach the MCP token service/)
})
