import { auth, authConfigured } from "@/auth"
import { db } from "@/lib/db"
import { failure } from "@/lib/http"
import { barberHours } from "@/lib/booking"

async function hours(request: Request) {
  const denied = () => failure("Acceso restringido.", 403)
  const unavailable = () => failure("No pudimos acceder a tus horarios.", 503)
  try {
    const user = authConfigured() ? (await auth())?.user : null
    if (user?.role !== "BARBER" || !user.id) return denied()
    const args: { p_actor: string; p_week?: unknown } = { p_actor: user.id }
    if (request.method === "PUT") {
      if (request.headers.get("sec-fetch-site") === "cross-site" ||
          request.headers.get("content-type")?.split(";")[0].trim() !== "application/json") return denied()
      const parsed = barberHours.safeParse(await request.json().catch(() => null))
      if (!parsed.success) return failure("Revisá las franjas. Cada una debe durar al menos 45 minutos y no superponerse.", 400)
      args.p_week = parsed.data.week
    }
    const { data, error } = await db().rpc("barber_hours", args)
    if (error?.code === "PT403") return denied()
    if (error) return unavailable()
    return Response.json({ week: data }, { headers: { "Cache-Control": "private, no-store" } })
  } catch {
    return unavailable()
  }
}

export { hours as GET, hours as PUT }
