import { adminGuard, failure } from "@/lib/http"
import { notifyBarber } from "./barber-email"
import { db } from "@/lib/db"
import { adminBooking, slotsFor, uuid } from "./booking"

export function bookingError(error: { code: string }) {
  switch (error.code) {
    case "23P01":
    case "PT409":
      return failure("Ese horario ya no está disponible.", 409)
    case "23503":
    case "PT404":
      return failure("Servicio o barbero no disponible.", 404)
    case "PT400":
    case "23514":
    case "22008":
      return failure("Revisá los datos del turno.", 400)
    default:
      return failure("No pudimos consultar o guardar el turno.", 500)
  }
}

type Selection = { service_id: string; barber_id: string; date: string }

export async function bookingOptions(client: ReturnType<typeof db>, selection: Selection) {
  const { service_id, barber_id, date } = selection
  const [service, barber, day] = await Promise.all([
    client.from("services").select("id").eq("id", service_id)
      .eq("active", true).eq("is_haircut", true).maybeSingle(),
    client.from("barbers").select("name,week").eq("id", barber_id).eq("active", true).maybeSingle(),
    client.rpc("shop_day", { p_date: date }).single(),
  ])
  const error = service.error ?? barber.error ?? day.error
  if (error) return bookingError(error)
  if (!service.data) return failure("Servicio no disponible.", 404)
  if (!barber.data) return failure("Barbero no disponible.", 404)
  if (!day.data) return failure("No pudimos consultar los horarios.", 503)
  return { barber: barber.data, day: day.data as { opens: string; closes: string; closed: boolean } }
}

export async function validateSlot(client: ReturnType<typeof db>, input: Selection & { time: string }) {
  const options = await bookingOptions(client, input)
  if (options instanceof Response) return options
  // SQL comprueba los solapamientos al escribir, incluso entre solicitudes concurrentes.
  if (!slotsFor(input.date, options.day, [], new Date(), options.barber.week).includes(input.time)) {
    return bookingError({ code: "PT409" })
  }
  return options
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
  const schema = id ? adminBooking.extend({ barber_id: uuid.nullable() }) : adminBooking.extend({
    status: adminBooking.shape.status.default("confirmed"),
  })
  const input = schema.safeParse(await request.json().catch(() => null))
  if (!input.success || (id && (!uuid.safeParse(id).success || (input.data.id && input.data.id !== id)))) {
    return failure("Revisá los datos del turno.", 400)
  }
  // PostgreSQL fija la duración según el servicio y conserva la original en ediciones de contacto.
  const { service_id, barber_id, date, time, name, email, whatsapp, status } = input.data
  const values = { service_id, barber_id, date, time, name, email, whatsapp, status }
  const client = db()
  let validate = true
  if (id) {
    const { data: previous, error } = await client.from("bookings")
      .select("service_id,barber_id,date,time,status").eq("id", id).maybeSingle()
    if (error) return bookingError(error)
    if (!previous) return failure("Turno inexistente.", 404)
    // Permitir cancelar o corregir el contacto de un turno histórico sin reprogramarlo.
    validate = previous.service_id !== service_id || previous.barber_id !== barber_id ||
      previous.date !== date || previous.time.slice(0, 5) !== time ||
      (previous.status !== status && status === "confirmed")
  }
  if (validate) {
    if (!barber_id) return failure("Elegí un barbero para reprogramar el turno.", 400)
    const selection = { service_id, barber_id, date, time }
    const options = status === "confirmed"
      ? await validateSlot(client, selection)
      : await bookingOptions(client, selection)
    if (options instanceof Response) return options
  }
  const table = client.from("bookings")
  const query = id ? table.update(values).eq("id", id) : table.insert(values)
  const { data, error } = await query.select().maybeSingle()
  if (error) return bookingError(error)
  if (!data) return failure("Turno inexistente.", 404)
  if (validate && data.status === "confirmed") await notifyBarber(client, data, Boolean(id))
  return Response.json(data, { status: id ? 200 : 201 })
}
