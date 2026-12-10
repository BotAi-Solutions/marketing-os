// MCP token helpers: the token format, its SHA-256 lookup hash, and AES-GCM sealing keyed by the token itself (HKDF), so a cached session is useless without the token.

/** `bmcp_` plus 32 random bytes as unpadded base64url; the console generates it in the browser. */
export const MCP_TOKEN = /^bmcp_[A-Za-z0-9_-]{43}$/

export const isMcpToken = (value: unknown): value is string => typeof value === 'string' && MCP_TOKEN.test(value)

const encoder = new TextEncoder()

const toBase64Url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')

function fromBase64Url(text: string): Uint8Array<ArrayBuffer> {
  const padded = text.replaceAll('-', '+').replaceAll('_', '/') + '='.repeat((4 - (text.length % 4)) % 4)
  return Uint8Array.from(atob(padded), (c) => c.charCodeAt(0))
}

/** Hex SHA-256 of the whole token: what mcp_tokens.token_hash stores. */
export async function hashToken(token: string): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(token)))
  return Array.from(digest, (b) => b.toString(16).padStart(2, '0')).join('')
}

// Derives the sealing key from the token; the stored hash cannot reproduce it.
async function sealingKey(token: string): Promise<CryptoKey> {
  const material = await crypto.subtle.importKey('raw', encoder.encode(token), 'HKDF', false, ['deriveKey'])
  return crypto.subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt: encoder.encode('botai-mcp-session-v1'), info: encoder.encode('session') },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  )
}

/** Encrypts a JSON value as `v1.<iv>.<ciphertext>`. */
export async function seal(token: string, value: unknown): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const ciphertext = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await sealingKey(token), encoder.encode(JSON.stringify(value))))
  return `v1.${toBase64Url(iv)}.${toBase64Url(ciphertext)}`
}

/** Decrypts what `seal` produced with the same token; throws if the token or data differ. */
export async function unseal<T>(token: string, sealed: string): Promise<T> {
  const [version, iv, ciphertext] = sealed.split('.')
  if (version !== 'v1' || !iv || !ciphertext) throw new Error('Unknown sealed format')
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromBase64Url(iv) }, await sealingKey(token), fromBase64Url(ciphertext))
  return JSON.parse(new TextDecoder().decode(plain)) as T
}
