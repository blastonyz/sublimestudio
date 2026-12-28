import { z } from "zod"
import { db } from "@/lib/db"
import { adminGuard, failure } from "@/lib/http"

const invitation = z.strictObject({
  email: z.string().trim().toLowerCase().max(254).pipe(z.email()),
})

export async function POST(request: Request) {
  const denied = await adminGuard()
  if (denied) return denied
  if (request.headers.get("sec-fetch-site") === "cross-site" ||
      request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
    return failure("Acceso restringido.", 403)
  }

  const parsed = invitation.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return failure("Revisá el correo de la invitación.", 400)

  try {
    // La plantilla Invite user debe usar {{ .RedirectTo }}#token_hash={{ .TokenHash }}.
    const target = new URL("/login/activar", process.env.AUTH_URL)
    if (target.protocol !== "https:" &&
        !(target.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(target.hostname))) {
      return failure("Revisá la configuración de activación.", 503)
    }
    const { data, error } = await db().auth.admin.inviteUserByEmail(parsed.data.email, {
      redirectTo: target.href,
    })
    if (error?.code === "email_exists" || error?.code === "user_already_exists" || error?.status === 409) {
      return failure("La cuenta ya existe. Actualizá la lista y revisá su estado.", 409)
    }
    if (error?.status === 429) return failure("Demasiadas invitaciones. Intentá más tarde.", 429)
    if (error || !data.user?.id) return failure("No pudimos confirmar la invitación.", 503)
    return Response.json({ ok: true })
  } catch {
    return failure("No pudimos confirmar la invitación.", 503)
  }
}
