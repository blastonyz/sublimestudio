import { uuid } from "@/lib/booking"
import { bookingError, handleBooking, saveAdminBooking } from "@/lib/booking-api"
import { db } from "@/lib/db"
import { failure } from "@/lib/http"

type Context = { params: Promise<{ id: string }> }

export function PATCH(request: Request, context: Context) {
  return handleBooking(async () => saveAdminBooking(request, (await context.params).id), true)
}

export function DELETE(_request: Request, context: Context) {
  return handleBooking(async () => {
    const { id } = await context.params
    if (!uuid.safeParse(id).success) return failure("Identificador inválido.", 400)
    const { data, error } = await db().from("bookings").delete().eq("id", id).select().maybeSingle()
    if (error) return bookingError(error)
    return data ? Response.json(data) : failure("Turno inexistente.", 404)
  }, true)
}
