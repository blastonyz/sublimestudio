import { createClient } from "@supabase/supabase-js"

export function db() {
  const { NEXT_PUBLIC_SUPABASE_URL: url } = process.env
  const key = process.env.SUPABASE_SECRET_KEY?.trim() || process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()
  if (!url || !key) throw new Error("Falta configurar Supabase")
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } })
}
