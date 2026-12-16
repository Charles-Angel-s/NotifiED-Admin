import { createClient, type SupabaseClient } from '@supabase/supabase-js'

let client: SupabaseClient | undefined

export function getPortalRole() {
  if (/^\/super-admin\/?$/.test(window.location.pathname)) return 'super_admin'
  const workspace = new URLSearchParams(window.location.search).get('workspace')
  return workspace === 'organizer' || workspace === 'admin' ? workspace : null
}

export function getSupabaseClient() {
  const VITE_SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL
  const VITE_SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY
  if (!VITE_SUPABASE_URL || !VITE_SUPABASE_ANON_KEY) {
    throw new Error('Add the Supabase URL and anon key to the Admin app .env.local file.')
  }

  const portalRole = getPortalRole()
  const project = new URL(VITE_SUPABASE_URL).hostname.split('.')[0]
  const storageKey = portalRole === 'organizer' || portalRole === 'admin'
    ? `sb-${project}-auth-token-${portalRole}`
    : undefined

  client ??= createClient(VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY, {
    auth: {
      autoRefreshToken: true,
      persistSession: true,
      detectSessionInUrl: false,
      ...(storageKey && { storageKey }),
    },
  })

  return client
}
