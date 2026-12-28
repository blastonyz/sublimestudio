import { z } from "zod"
import { db } from "@/lib/db"
import { adminGuard, failure } from "@/lib/http"

const hour = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/)
const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3))
const week = z.array(z.strictObject({ opens: hour, closes: hour, closed: z.boolean() })
  .refine(day => day.closed || minutes(day.closes) - minutes(day.opens) >= 45)).length(7)

async function hours(request: Request) {
  const denied = await adminGuard()
  if (denied) return denied
  const unavailable = () => failure("No pudimos acceder a los horarios generales.", 503)
  try {
    const client = db()
    if (request.method === "GET") {
      const { data, error } = await client.from("shop_hours").select("opens,closes,closed").order("weekday")
      if (error || data?.length !== 7) return unavailable()
      return Response.json(data, { headers: { "Cache-Control": "private, no-store" } })
    }
    if (request.headers.get("sec-fetch-site") === "cross-site" ||
        request.headers.get("content-type")?.split(";")[0] !== "application/json") return failure("Acceso restringido.", 403)
    const input = week.safeParse(await request.json().catch(() => null))
    if (!input.success) return failure("Revisá los siete días. Cada jornada abierta debe durar al menos 45 minutos.", 400)
    const { error } = await client.rpc("save_shop_hours", { p_week: input.data })
    if (error?.code === "PT409") {
      const date = /^\d{4}-\d{2}-\d{2}$/.test(error.message) ? " del " + error.message.split("-").reverse().join("/") : ""
      return failure("El cambio deja turnos confirmados" + date + " fuera de horario. Reprogramalos o agregá una excepción para esa fecha.", 409)
    }
    if (error) return unavailable()
    return Response.json(input.data)
  } catch {
    return unavailable()
  }
}

export { hours as GET, hours as PUT }
