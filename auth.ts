import NextAuth from "next-auth";
import Credentials from "next-auth/providers/credentials";
import { createClient } from "@supabase/supabase-js";

const { NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, NEXT_PUBLIC_SUPABASE_ANON_KEY } = process.env;
const url = NEXT_PUBLIC_SUPABASE_URL?.trim();
const key = NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim() || NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim();

export function authConfigured() {
  return Boolean(url && /^https?:\/\//.test(url) && URL.canParse(url) &&
    key && process.env.AUTH_SECRET?.trim());
}

function supabase(accessToken?: string) {
  return createClient(url!, key!, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: {
      headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : {},
      fetch: (input, init) => fetch(input, { ...init, cache: "no-store" }),
    },
  });
}

export async function readRole(id: string, accessToken: string) {
  try {
    const { data, error } = await supabase(accessToken)
      .from("user_roles")
      .select("role")
      .eq("user_id", id)
      .single();
    const role = data?.role;
    if (!error && (role === "ADMIN" || role === "BARBER" || role === "CUSTOMER")) return role;
  } catch {
    // Ante fallas de conexión, nunca reutilizar un permiso anterior.
  }
  return null;
}

export const { handlers, auth, signIn, signOut } = NextAuth({
  pages: { signIn: "/login", error: "/login" },
  session: { strategy: "jwt", maxAge: 3600 },
  providers: [
    Credentials({
      credentials: { email: { type: "email" }, password: { type: "password" } },
      async authorize({ email, password }) {
        if (!authConfigured() || typeof email !== "string" ||
            typeof password !== "string" || !email.trim() || !password) return null;

        const { data, error } = await supabase().auth.signInWithPassword({
          email: email.trim(), password,
        });
        if (error || !data.session?.expires_at) return null;
        return {
          id: data.user.id,
          email: data.user.email,
          supabaseToken: data.session.access_token,
          expiresAt: data.session.expires_at,
        };
      },
    }),
  ],
  callbacks: {
    jwt({ token, user }) {
      if (user) {
        token.supabaseToken = user.supabaseToken;
        token.expiresAt = user.expiresAt;
      }
      if (typeof token.expiresAt !== "number" || Date.now() >= token.expiresAt * 1000)
        return null;
      return token;
    },
    async session({ session, token }) {
      const id = token.sub;
      if (id && typeof token.supabaseToken === "string" && authConfigured()) {
        session.user.id = id;
        session.user.role = await readRole(id, token.supabaseToken);
      }
      return session;
    },
  },
});

export async function isAdmin(): Promise<boolean> {
  if (!authConfigured()) return false;
  return (await auth())?.user?.role === "ADMIN";
}
