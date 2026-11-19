// Supabase Auth implementation of AuthService: email/password sign-in, plus email links for invites and resets.
import type { AuthError, Session as SupabaseSession } from '@supabase/supabase-js'
import { displayNameFromEmail } from '@/lib/auth/displayName'
import type { AuthService, Session } from '@/lib/auth/types'
import { emailLinkError, emailLinkType, supabase } from '@/lib/supabase/client'

// Invite and reset links sign the user in without a password, so the app asks them to set one first.
let needsPassword = emailLinkType === 'invite' || emailLinkType === 'recovery'
let linkError = emailLinkError

// Turns Supabase Auth errors into messages the sign-in forms can show as-is.
function fail(error: AuthError): never {
  if (error.code === 'invalid_credentials') throw new Error('Email or password is incorrect.')
  if (error.code === 'email_not_confirmed') throw new Error('Confirm your email first, using the link we sent you.')
  if (error.code === 'same_password') throw new Error('Choose a password different from your current one.')
  if (error.code === 'weak_password') throw new Error('That password is too weak. Use a longer one.')
  if (error.status === 429) throw new Error('Too many attempts. Wait a minute and try again.')
  throw new Error(error.message)
}

function toSession(session: SupabaseSession | null): Session | null {
  if (!session) return null
  const { user } = session
  const email = user.email ?? ''
  const fullName = user.user_metadata.full_name
  return {
    user: {
      id: user.id,
      email,
      // user_metadata is user-editable, so it only feeds the display name, never access.
      name: typeof fullName === 'string' && fullName.trim() ? fullName.trim() : displayNameFromEmail(email),
      // app_metadata is admin-only; RLS checks the same flag.
      approved: user.app_metadata.team_member === true,
    },
    expires_at: session.expires_at ? new Date(session.expires_at * 1000).toISOString() : null,
    needsPassword,
  }
}

export function createSupabaseAuth(): AuthService {
  return {
    async signIn(email, password) {
      const { data, error } = await supabase.auth.signInWithPassword({ email: email.trim(), password })
      if (error) fail(error)
      needsPassword = false
      linkError = null
      return toSession(data.session)!
    },

    async signOut() {
      needsPassword = false
      const { error } = await supabase.auth.signOut({ scope: 'local' })
      if (error) fail(error)
    },

    async getSession() {
      // Resolves after the client has processed any email-link hash, so invite and reset sessions are included.
      const { data } = await supabase.auth.getSession()
      return toSession(data.session)
    },

    async refresh() {
      const { data, error } = await supabase.auth.refreshSession()
      if (error) fail(error)
      return toSession(data.session)
    },

    async sendPasswordReset(email) {
      // The link lands on the app root; the 'recovery' hash type then routes to /set-password.
      const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo: window.location.origin })
      if (error) fail(error)
    },

    async updatePassword(password) {
      // Cleared up front so the USER_UPDATED event already carries needsPassword: false; restored on failure.
      const previous = needsPassword
      needsPassword = false
      const { error } = await supabase.auth.updateUser({ password })
      if (error) {
        needsPassword = previous
        fail(error)
      }
    },

    linkError: () => linkError,

    onChange(callback) {
      const { data } = supabase.auth.onAuthStateChange((event, session) => {
        if (event === 'PASSWORD_RECOVERY') needsPassword = true
        // Never await Supabase calls in here: the client holds a lock while notifying.
        callback(toSession(session))
      })
      return () => data.subscription.unsubscribe()
    },
  }
}
