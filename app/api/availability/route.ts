import { availability, slotsFor } from "@/lib/booking"
import { bookingError, bookingOptions, handleBooking } from "@/lib/booking-api"
import { db } from "@/lib/db"
import { failure } from "@/lib/http"

export function GET(request: Request) {
  return handleBooking(async () => {
    const input = availability.safeParse(Object.fromEntries(new URL(request.url).searchParams))
    if (!input.success) return failure("Revisá la fecha, el servicio y el barbero.", 400)
    const { date, barber_id } = input.data
    const client = db()
    const [options, bookings] = await Promise.all([
      bookingOptions(client, input.data),
      client.from("bookings").select("time,duration").eq("date", date)
        .eq("barber_id", barber_id).eq("status", "confirmed"),
    ])
    if (options instanceof Response) return options
    if (bookings.error) return bookingError(bookings.error)
    return Response.json({ slots: slotsFor(date, options.day, bookings.data, new Date(), options.barber.week) })
  })
}
