// Mock AuthService: auto-signs-in a demo user on first visit, accepts any valid-looking credentials, and keeps MCP tokens in localStorage.
import { displayNameFromEmail } from '@/lib/auth/displayName'
import { checkMcpTokenInput, daysFromNow, generateMcpToken } from '@/lib/auth/mcpToken'
import type { AuthService, McpToken, Session, User } from '@/lib/auth/types'

const STORAGE_KEY = 'botai-console:session'
const TOKENS_KEY = 'botai-console:mcp-tokens'
const SIGNED_OUT = 'signed-out'

const DEMO_USER: User = { id: 'demo-user', email: 'demo@botai.example', name: 'Demo Marketer' }

const wait = (ms = 250) => new Promise((resolve) => setTimeout(resolve, ms))

function read(): string | null {
  try {
    return localStorage.getItem(STORAGE_KEY)
  } catch {
    return null
  }
}

function write(value: string) {
  try {
    localStorage.setItem(STORAGE_KEY, value)
  } catch {
    // Storage blocked: the session lives in memory only.
  }
}

// Demo tokens only list in the console; no MCP server accepts them.
function readTokens(): McpToken[] {
  try {
    return JSON.parse(localStorage.getItem(TOKENS_KEY) ?? '[]') as McpToken[]
  } catch {
    return []
  }
}

function writeTokens(tokens: McpToken[]) {
  try {
    localStorage.setItem(TOKENS_KEY, JSON.stringify(tokens))
  } catch {
    // Storage blocked: tokens are not kept.
  }
}

// Upgrades sessions stored before `needsPassword` existed.
const normalize = (session: Session): Session => ({ ...session, needsPassword: false })

export function createMockAuth(): AuthService {
  const listeners = new Set<(session: Session | null) => void>()
  let current: Session | null = null

  const emit = (session: Session | null) => {
    current = session
    listeners.forEach((cb) => cb(session))
  }

  return {
    async getSession() {
      await wait(100)
      if (current) return current
      const stored = read()
      if (stored === SIGNED_OUT) return null
      if (stored) {
        try {
          current = normalize(JSON.parse(stored) as Session)
          return current
        } catch {
          // Fall through to auto sign-in.
        }
      }
      // First visit: auto sign-in the demo user so the app opens straight to the dashboard.
      current = { user: DEMO_USER, expires_at: null, needsPassword: false }
      write(JSON.stringify(current))
      return current
    },

    async signIn(email, password) {
      await wait()
      const cleanEmail = email.trim().toLowerCase()
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) throw new Error('Enter a valid email address.')
      if (password.length < 6) throw new Error('Password must be at least 6 characters.')
      const user: User =
        cleanEmail === DEMO_USER.email
          ? DEMO_USER
          : { id: `user-${cleanEmail}`, email: cleanEmail, name: displayNameFromEmail(cleanEmail) }
      const session: Session = { user, expires_at: null, needsPassword: false }
      write(JSON.stringify(session))
      emit(session)
      return session
    },

    async signOut() {
      await wait(100)
      write(SIGNED_OUT)
      emit(null)
    },

    async sendPasswordReset() {
      await wait()
    },

    async updatePassword() {
      await wait()
    },

    linkError: () => null,

    onChange(callback) {
      listeners.add(callback)
      return () => listeners.delete(callback)
    },

    async listMcpTokens() {
      await wait(100)
      return readTokens()
    },

    async createMcpToken({ name, days, scope, includeProspects }) {
      await wait()
      const clean = checkMcpTokenInput(name, days)
      const { secret, prefix } = await generateMcpToken()
      const token: McpToken = {
        id: crypto.randomUUID(),
        name: clean,
        prefix,
        scope,
        includeProspects,
        createdAt: new Date().toISOString(),
        expiresAt: daysFromNow(days),
        lastUsedAt: null,
      }
      writeTokens([token, ...readTokens()])
      return { ...token, secret }
    },

    async revokeMcpToken(id) {
      await wait(100)
      writeTokens(readTokens().filter((t) => t.id !== id))
    },
  }
}
