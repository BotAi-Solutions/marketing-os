// Creates MCP tokens in the browser: 32 random bytes as `bmcp_…`, plus the SHA-256 the server stores and looks them up by.

/** Display prefix length: `bmcp_` and four characters, matching mcp_tokens.token_prefix. */
const PREFIX_LENGTH = 9

/** Longest lifetime a token may have; the database allows a little more. */
export const MCP_TOKEN_MAX_DAYS = 365

const toBase64Url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')

async function sha256Hex(text: string): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))
  return Array.from(digest, (b) => b.toString(16).padStart(2, '0')).join('')
}

export async function generateMcpToken(): Promise<{ secret: string; prefix: string; hash: string }> {
  const secret = `bmcp_${toBase64Url(crypto.getRandomValues(new Uint8Array(32)))}`
  return { secret, prefix: secret.slice(0, PREFIX_LENGTH), hash: await sha256Hex(secret) }
}

// Checks a name and lifetime before anything is generated or sent.
export function checkMcpTokenInput(name: string, days: number): string {
  const clean = name.trim()
  if (!clean) throw new Error('Give the token a name, such as the app that will use it.')
  if (clean.length > 60) throw new Error('Keep the name under 60 characters.')
  if (!Number.isInteger(days) || days < 1 || days > MCP_TOKEN_MAX_DAYS) throw new Error(`Choose a lifetime of 1 to ${MCP_TOKEN_MAX_DAYS} days.`)
  return clean
}

export const daysFromNow = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString()
