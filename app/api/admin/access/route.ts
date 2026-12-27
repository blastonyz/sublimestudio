import { z } from "zod"
import { auth, authConfigured } from "@/auth"
import { db } from "@/lib/db"
import { failure } from "@/lib/http"

const link = z.strictObject({ barber_id: z.uuid(), user_id: z.uuid() })

function accessError(code: string) {
  if (code === "PT403") return failure("Acceso restringido.", 403)
  if (code === "PT404") return failure("Se necesita una cuenta de Supabase con el correo verificado.", 404)
  if (code === "23505" || code === "PT409") {
    return failure("Revisá que la cuenta y el barbero estén disponibles. Actualizá la lista.", 409)
  }
  return failure("No pudimos gestionar los accesos.", 503)
}

async function access(request: Request) {
  try {
    const user = authConfigured() ? (await auth())?.user : null
    if (user?.role !== "ADMIN" || !user.id) return accessError("PT403")
    const client = db()
    if (request.method === "GET") {
      const { data, error } = await client.rpc("barber_directory", { p_actor: user.id })
      return error ? accessError(error.code) : Response.json(data, { headers: { "Cache-Control": "private, no-store" } })
    }
    if (!request.headers.get("content-type")?.startsWith("application/json") ||
        request.headers.get("sec-fetch-site") === "cross-site") return accessError("PT403")
    const body = await request.json().catch(() => null)
    const parsed = link.safeParse(body)
    if (!parsed.success) return failure("Revisá el barbero y la cuenta.", 400)
    const input = parsed.data
    const operation = request.method === "POST" ? "link_barber_account" : "revoke_barber_access"
    const { error } = await client.rpc(operation, {
      p_actor: user.id, p_barber: input.barber_id, p_user: input.user_id,
    })
    return error ? accessError(error.code) : Response.json({ ok: true })
  } catch {
    return accessError("")
  }
}

export { access as GET, access as POST, access as DELETE }
