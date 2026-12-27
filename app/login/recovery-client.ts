import { createClient, type SupabaseClient } from "@supabase/supabase-js";

let client: SupabaseClient | undefined;

export function recoveryClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return null;
  if (client) return client;

  // Solo el verificador PKCE debe sobrevivir al abrir el correo en otra pestaña.
  const memory = new Map<string, string>();
  client = createClient(url, key, {
    auth: {
      flowType: "pkce",
      storageKey: "sublime-recovery",
      autoRefreshToken: false,
      detectSessionInUrl: false,
      storage: {
        getItem(name) {
          return name.endsWith("-code-verifier") ? localStorage.getItem(name) : memory.get(name) ?? null;
        },
        setItem(name, value) {
          if (name.endsWith("-code-verifier")) localStorage.setItem(name, value);
          else memory.set(name, value);
        },
        removeItem(name) {
          if (name.endsWith("-code-verifier")) localStorage.removeItem(name);
          else memory.delete(name);
        },
      },
    },
  });
  return client;
}
