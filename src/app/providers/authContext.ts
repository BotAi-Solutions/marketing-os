// Auth context object, kept apart from the provider so fast refresh keeps working.
import { createContext } from 'react'
import type { AuthService, Session } from '@/lib/auth'

export type AuthContextValue = Pick<AuthService, 'signIn' | 'signOut' | 'refresh' | 'sendPasswordReset' | 'updatePassword' | 'linkError'> & {
  session: Session | null
  /** True until the first getSession() resolves. */
  loading: boolean
}

export const AuthContext = createContext<AuthContextValue | null>(null)
