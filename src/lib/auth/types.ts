// Backend-agnostic auth contract, implemented by mockAuth and supabaseAuth.

/** `approved` mirrors the server-side access flag that RLS checks; unapproved users see no data. */
export type User = { id: string; email: string; name: string; approved: boolean }

/** `needsPassword` is true after an invite or reset link signs the user in without a password. */
export type Session = { user: User; expires_at: string | null; needsPassword: boolean }

export interface AuthService {
  signIn(email: string, password: string): Promise<Session>
  signOut(): Promise<void>
  getSession(): Promise<Session | null>
  /** Re-reads the session from the server, picking up a newly granted approval. */
  refresh(): Promise<Session | null>
  /** Emails a link that signs the user in to choose a new password. */
  sendPasswordReset(email: string): Promise<void>
  /** Sets the signed-in user's password and clears `needsPassword`. */
  updatePassword(password: string): Promise<void>
  /** Error from an expired or invalid email link the app was opened with, if any. */
  linkError(): string | null
  /** Subscribes to sign-in/sign-out; returns an unsubscribe function. */
  onChange(callback: (session: Session | null) => void): () => void
}
