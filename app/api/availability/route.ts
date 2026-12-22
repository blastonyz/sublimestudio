import { availability, slotsFor } from "@/lib/booking"
import { bookingError, handleBooking } from "@/lib/booking-api"
import { db } from "@/lib/db"
import { failure } from "@/lib/http"

export function GET(request: Request) {
  return handleBooking(async () => {
    const input = availability.safeParse(Object.fromEntries(new URL(request.url).searchParams))
    if (!input.success) return failure("Revisá la fecha y el servicio.", 400)
    const { date, service_id } = input.data
    const client = db()
    const [service, day, bookings] = await Promise.all([
      client.from("services").select("duration").eq("id", service_id).eq("active", true).maybeSingle(),
      client.from("days").select("opens,closes,closed").eq("date", date).maybeSingle(),
      client.from("bookings").select("time,duration").eq("date", date).eq("status", "confirmed"),
    ])
    if (service.error) return bookingError(service.error)
    if (day.error) return bookingError(day.error)
    if (bookings.error) return bookingError(bookings.error)
    if (!service.data) return failure("Servicio no disponible.", 404)
    return Response.json({ slots: slotsFor(date, service.data.duration, day.data, bookings.data) })
  })
}
