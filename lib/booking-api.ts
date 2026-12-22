import { adminGuard, failure } from "@/lib/http"
import { db } from "@/lib/db"
import { adminBooking, uuid } from "./booking"

export function bookingError(error: { code: string }) {
  switch (error.code) {
    case "23P01":
    case "PT409":
      return failure("Ese horario ya no está disponible.", 409)
    case "23503":
    case "PT404":
      return failure("Servicio no disponible.", 404)
    case "23514":
    case "22008":
      return failure("Revisá los datos del turno.", 400)
    default:
      return failure("No pudimos consultar o guardar el turno.", 500)
  }
}

export async function handleBooking(action: () => Promise<Response>, admin = false) {
  try {
    if (admin) {
      const denied = await adminGuard()
      if (denied) return denied
    }
    return await action()
  } catch {
    return failure("No pudimos acceder a la agenda.", 500)
  }
}

export async function saveAdminBooking(request: Request, id?: string) {
  const schema = id ? adminBooking : adminBooking.extend({
    status: adminBooking.shape.status.default("confirmed"),
  })
  const input = schema.safeParse(await request.json().catch(() => null))
  if (!input.success || (id && (!uuid.safeParse(id).success || (input.data.id && input.data.id !== id)))) {
    return failure("Revisá los datos del turno.", 400)
  }
  // PostgreSQL fija la duración según el servicio y conserva la original en ediciones de contacto.
  const { service_id, date, time, name, email, whatsapp, status } = input.data
  const values = { service_id, date, time, name, email, whatsapp, status }
  const table = db().from("bookings")
  const query = id ? table.update(values).eq("id", id) : table.insert(values)
  const { data, error } = await query.select().maybeSingle()
  if (error) return bookingError(error)
  return data ? Response.json(data, { status: id ? 200 : 201 }) : failure("Turno inexistente.", 404)
}
