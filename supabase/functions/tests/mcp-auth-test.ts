// Unit tests for the MCP token helpers: format, lookup hash, and sealing that only the same token can open; run with `deno test tests/mcp-auth-test.ts`.
import { assert, assertEquals, assertNotEquals, assertRejects } from 'jsr:@std/assert@1'
import { hashToken, isMcpToken, seal, unseal } from '../mcp-auth/seal.ts'

const token = `bmcp_${'a'.repeat(43)}`
const other = `bmcp_${'b'.repeat(43)}`

Deno.test('only bmcp_ tokens with 43 base64url characters are accepted', () => {
  assert(isMcpToken(token))
  assert(isMcpToken('bmcp_' + 'Az09_-'.repeat(7) + 'x'))
  for (const bad of [`bmcp_${'a'.repeat(42)}`, `bmcp_${'a'.repeat(44)}`, `xmcp_${'a'.repeat(43)}`, `bmcp_${'a'.repeat(42)}=`, 42, null]) assert(!isMcpToken(bad))
})

Deno.test('the lookup hash is the hex SHA-256 of the whole token, the same as the browser computes', async () => {
  assertEquals(await hashToken('abc'), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad')
  assertEquals((await hashToken(token)).length, 64)
})

Deno.test('a sealed session opens with its token and fails with any other', async () => {
  const value = { access_token: 'at', refresh_token: 'rt', expires_at: 123 }
  const sealed = await seal(token, value)
  assert(sealed.startsWith('v1.'))
  assertEquals(await unseal(token, sealed), value)
  assertNotEquals(await seal(token, value), sealed, 'a fresh IV each time')
  await assertRejects(() => unseal(other, sealed))
  await assertRejects(() => unseal(token, sealed.slice(0, -2) + 'AA'))
})
