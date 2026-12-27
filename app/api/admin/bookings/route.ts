import { adminBookingFilters } from "@/lib/booking"
import { failure } from "@/lib/http"
import { bookingError, handleBooking, saveAdminBooking } from "@/lib/booking-api"
import { db } from "@/lib/db"
import type { Booking } from "@/lib/types"

export function GET(request: Request) {
  return handleBooking(async () => {
    const filters = adminBookingFilters.safeParse(Object.fromEntries(new URL(request.url).searchParams))
    if (!filters.success) return failure("Barbero inválido.", 400)
    const client = db()
    const rows: Booking[] = []
    // Supabase limita las filas por respuesta.
    while (true) {
      const { data, error } = await client.from("bookings").select().match(filters.data)
        .order("date").order("time").order("id").range(rows.length, rows.length + 499)
      if (error) return bookingError(error)
      if (!data.length) break
      rows.push(...data as Booking[])
    }
    return Response.json(rows)
  }, true)
}

export function POST(request: Request) {
  return handleBooking(() => saveAdminBooking(request), true)
}
