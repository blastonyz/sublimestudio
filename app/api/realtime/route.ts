import { getToken } from "next-auth/jwt"
import { authConfigured, readRole } from "@/auth"
import { failure } from "@/lib/http"

export async function GET(request: Request) {
  const denied = () => failure("Acceso restringido.", 403)
  const site = request.headers.get("sec-fetch-site")
  if (!authConfigured() || (site && site !== "same-origin")) return denied()
  const token = await getToken({
    req: request, secret: process.env.AUTH_SECRET,
    secureCookie: (process.env.AUTH_URL || request.url).startsWith("https:"),
  })
  if (!token?.sub || typeof token.supabaseToken !== "string" ||
      typeof token.expiresAt !== "number" || token.expiresAt * 1000 <= Date.now()) return denied()
  const role = await readRole(token.sub, token.supabaseToken)
  if (role !== "ADMIN" && role !== "BARBER") return denied()
  // Solo el JWT de usuario de Supabase. No se publica en /api/auth/session ni se guarda en el navegador.
  return Response.json({
    url: process.env.NEXT_PUBLIC_SUPABASE_URL,
    key: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    accessToken: token.supabaseToken, expiresAt: token.expiresAt, topic: "agenda:" + token.sub,
  }, { headers: { "Cache-Control": "private, no-store", "Vary": "Cookie" } })
}
