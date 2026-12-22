import { bookingError, handleBooking, saveAdminBooking } from "@/lib/booking-api"
import { db } from "@/lib/db"
import type { Booking } from "@/lib/types"

export function GET() {
  return handleBooking(async () => {
    const client = db()
    const rows: Booking[] = []
    // Supabase limita las filas por respuesta.
    while (true) {
      const { data, error } = await client.from("bookings").select()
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
