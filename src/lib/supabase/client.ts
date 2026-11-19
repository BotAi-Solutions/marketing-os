// Shared browser Supabase client; only lib/data and lib/auth implementations may import it.
import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL
const publishableKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY

if (!url || !publishableKey) {
  throw new Error('Missing VITE_SUPABASE_URL or VITE_SUPABASE_PUBLISHABLE_KEY. Copy .env.example to .env and fill both.')
}

// Email links put their type (invite, recovery) or error in the URL hash, which the client clears on load, so read it first.
const linkParams = new URLSearchParams(window.location.hash.slice(1))

/** How the app was opened: 'invite', 'recovery', 'signup', 'magiclink', or null for a normal visit. */
export const emailLinkType = linkParams.get('type')

/** Why an email link failed (usually expired or already used), or null. */
export const emailLinkError = linkParams.get('error_description')

export const supabase = createClient(url, publishableKey)
