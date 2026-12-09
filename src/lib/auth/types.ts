// Backend-agnostic auth contract, implemented by mockAuth and supabaseAuth.

/** Access is per project (project membership), so the user itself carries no approval flag. */
export type User = { id: string; email: string; name: string }

/** `needsPassword` is true after an invite or reset link signs the user in without a password. */
export type Session = { user: User; expires_at: string | null; needsPassword: boolean }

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
}
