// The one place that picks the auth backend: Supabase Auth (createMockAuth from mockAuth.ts is the offline demo).
import { createSupabaseAuth } from '@/lib/auth/supabaseAuth'
import type { AuthService } from '@/lib/auth/types'

export type { AuthService, McpToken, McpTokenInput, NewMcpToken, Session, User } from '@/lib/auth/types'

export const auth: AuthService = createSupabaseAuth()
