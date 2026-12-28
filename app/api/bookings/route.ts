import { isIP } from "node:net"
import { Resend } from "resend"
import { notifyBarber } from "@/lib/barber-email"
import { booking } from "@/lib/booking"
import { whatsappHint } from "@/lib/whatsapp"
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
    if (!input.success) {
      const phoneError = input.error.issues.some(issue => issue.path[0] === "whatsapp")
      return failure(phoneError ? whatsappHint : "Revisá los datos del turno.", 400)
    }
    // Vercel establece la IP de origen. No aceptar IP ni navegador desde el JSON.
    const ip = (request.headers.get("x-vercel-forwarded-for") ??
      request.headers.get("x-real-ip") ?? request.headers.get("x-forwarded-for") ?? "").trim()
    if (!isIP(ip) || ip.includes("%")) return failure("No pudimos validar tu conexión. Contactanos por WhatsApp.", 400)
    const agent = (request.headers.get("user-agent") || "").trim().replace(/\s+/g, " ").toLowerCase() || "sin identificador"
    if (Buffer.byteLength(agent) > 2048) return failure("Navegador no válido.", 400)
    const client = db()
    const options = await validateSlot(client, input.data)
    if (options instanceof Response) return options
    const { data, error } = await client.rpc("reserve_online", {
      p_ip: ip, p_agent: agent, p_booking: input.data,
    })
    if (error) return bookingError(error)
    if (data?.duplicate) return failure("Este turno ya fue reservado. Revisá tu correo o contactanos por WhatsApp.", 422)
    if (data?.banned) return failure("No se permiten reservas online desde esta conexión y navegador. Contactanos por WhatsApp.", 403)
    if (data?.retry_after) {
      return Response.json({ error: "Ya se hicieron 3 reservas desde esta conexión y navegador en los últimos 7 días. Para otro turno, escribinos por WhatsApp." },
        { status: 429, headers: { "Retry-After": String(data.retry_after), "Cache-Control": "no-store" } })
    }
    if (!data?.id) return failure("No pudimos confirmar el turno.", 500)
    const { email, date, time } = input.data
    const [emailSent] = await Promise.all([
      confirmByEmail(email, date, time, options.barber.name),
      notifyBarber(client, { id: data.id, barber_id: input.data.barber_id, date, time, status: "confirmed" }),
    ])
    return Response.json({ id: data.id, emailSent }, { status: 201 })
  })
}
