import { Resend } from "resend"
import { booking } from "@/lib/booking"
import { bookingError, handleBooking, validateSlot } from "@/lib/booking-api"
import { db } from "@/lib/db"
import { failure } from "@/lib/http"

async function confirmByEmail(email: string, date: string, time: string, barber: string) {
  const { RESEND_API_KEY, EMAIL_FROM } = process.env
  if (!RESEND_API_KEY || !EMAIL_FROM) return false
  try {
    const result = await new Resend(RESEND_API_KEY).emails.send({
      from: EMAIL_FROM,
      to: email,
      subject: "Sublime Studio | Turno confirmado",
      text: `Te espera ${barber} el ${date.split("-").reverse().join("/")} a las ${time} (hora argentina) en Sublime Studio.`,
    })
    return Boolean(result.data?.id)
  } catch {
    return false
  }
}

export function POST(request: Request) {
  return handleBooking(async () => {
    const input = booking.safeParse(await request.json().catch(() => null))
    if (!input.success) return failure("Revisá los datos del turno.", 400)
    const client = db()
    const options = await validateSlot(client, input.data)
    if (options instanceof Response) return options
    const { data, error } = await client.from("bookings").insert(input.data).select("id").single()
    if (error) return bookingError(error)
    const { email, date, time } = input.data
    const emailSent = await confirmByEmail(email, date, time, options.barber.name)
    return Response.json({ id: data.id, emailSent }, { status: 201 })
  })
}
