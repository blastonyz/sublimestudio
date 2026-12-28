import { Resend } from "resend"
import { z } from "zod"
import type { db } from "./db"
import type { Booking } from "./types"

type Appointment = Pick<Booking, "id" | "barber_id" | "date" | "time" | "status">

export async function notifyBarber(client: ReturnType<typeof db>, appointment: Appointment, changed = false) {
  const { id, barber_id, date, time, status } = appointment
  if (!barber_id || status !== "confirmed") return
  const { RESEND_API_KEY, EMAIL_FROM, AUTH_URL } = process.env
  if (!RESEND_API_KEY || !EMAIL_FROM) {
    console.warn("Aviso al barbero sin configurar")
    return
  }
  try {
    const { data, error } = await client.rpc("booking_recipient", {
      p_booking: id, p_barber: barber_id, p_date: date, p_time: time,
    })
    if (error) {
      console.error("Error al consultar el destinatario del turno", error.code)
      return
    }
    const recipient = z.email().safeParse(data)
    if (!recipient.success) {
      console.warn("Barbero sin correo disponible", barber_id)
      return
    }
    const agenda = AUTH_URL && URL.canParse(AUTH_URL) ? new URL("/barbero", AUTH_URL) : null
    const title = changed ? "Turno actualizado" : "Nuevo turno"
    const day = date.split("-").reverse().join("/")
    const result = await new Resend(RESEND_API_KEY).emails.send({
      from: EMAIL_FROM,
      to: recipient.data,
      subject: `Sublime Studio | ${title} · ${day} a las ${time}`,
      text: [
        `${title} en tu agenda de Sublime Studio.`,
        `Corte · ${day} a las ${time} (hora argentina) · 45 minutos.`,
        agenda?.protocol === "https:" ? `Ver mi agenda: ${agenda.href}` : "Ingresá al panel para ver los detalles del turno.",
      ].join("\n\n"),
    })
    if (!result.data?.id) console.error("Resend rechazó el aviso al barbero", result.error?.name)
  } catch {
    // El turno ya está guardado. No provocar reintentos de la reserva por una falla del correo.
    console.error("No se pudo enviar el aviso al barbero")
  }
}
