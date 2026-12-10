// Backend-agnostic auth contract, implemented by mockAuth and supabaseAuth.

/** Access is per project (project membership), so the user itself carries no approval flag. */
export type User = { id: string; email: string; name: string }

/** `needsPassword` is true after an invite or reset link signs the user in without a password. */
export type Session = { user: User; expires_at: string | null; needsPassword: boolean }

/** A personal token that lets an MCP client (ChatGPT, Claude…) use the user's projects as them; only its prefix is kept for display. */
export type McpToken = {
  id: string
  name: string
  /** First characters of the token, e.g. `bmcp_Ab3x`, to tell tokens apart. */
  prefix: string
  /** 'read' only reads; 'write' may also create, edit and delete records. */
  scope: 'read' | 'write'
  /** Whether the token may see Prospects (personal contact data). */
  includeProspects: boolean
  createdAt: string
  expiresAt: string
  lastUsedAt: string | null
}

/** A token just created: `secret` is shown once and never stored, only its hash. */
export type NewMcpToken = McpToken & { secret: string }

/** What the user picks when creating a token. */
export type McpTokenInput = { name: string; days: number; scope: McpToken['scope']; includeProspects: boolean }

export interface AuthService {
  signIn(email: string, password: string): Promise<Session>
  signOut(): Promise<void>
  getSession(): Promise<Session | null>
  /** Emails a link that signs the user in to choose a new password. */
  sendPasswordReset(email: string): Promise<void>
  /** Sets the signed-in user's password and clears `needsPassword`. */
  updatePassword(password: string): Promise<void>
  /** Error from an expired or invalid email link the app was opened with, if any. */
  linkError(): string | null
  /** Subscribes to sign-in/sign-out; returns an unsubscribe function. */
  onChange(callback: (session: Session | null) => void): () => void
  /** The signed-in user's MCP tokens, newest first. */
  listMcpTokens(): Promise<McpToken[]>
  /** Creates an MCP token; the secret is in the result only. */
  createMcpToken(input: McpTokenInput): Promise<NewMcpToken>
  /** Deletes a token; clients using it are refused within a minute. */
  revokeMcpToken(id: string): Promise<void>
}
