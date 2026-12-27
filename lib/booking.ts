import { z } from "zod"
import type { Booking, Day } from "./types"

export const uuid = z.uuid()
export const adminBookingFilters = z.object({ barber_id: uuid.optional() })
export const availability = z.object({
  date: z.iso.date().refine(value => !value.startsWith("0000-")),
  service_id: uuid,
  barber_id: uuid,
})
export const booking = availability.extend({
  time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  name: z.string().trim().min(1).max(100).regex(/^[^\r\n]+$/),
  email: z.string().trim().max(254).pipe(z.email()),
  whatsapp: z.string().trim().max(32).regex(/^\+?[\d ().-]+$/)
    .refine(value => /^\d{7,15}$/.test(value.replace(/\D/g, ""))),
}).strict()

export const adminBooking = booking.extend({
  status: z.enum(["confirmed", "cancelled"]),
  id: uuid.optional(),
  duration: z.number().int().positive().optional(),
})

const argentina = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "America/Argentina/Buenos_Aires",
  year: "numeric", month: "2-digit", day: "2-digit",
  hour: "2-digit", minute: "2-digit", hourCycle: "h23",
})

function minutes(time: string) {
  const [hour, minute] = time.split(":").map(Number)
  return hour * 60 + minute
}

export function slotsFor(
  date: string,
  day: Pick<Day, "opens" | "closes" | "closed"> | null,
  bookings: Pick<Booking, "time" | "duration">[], // solo confirmados de esa fecha y barbero
  now = new Date(),
) {
  const [today, time] = argentina.format(now).split(" ")
  const weekday = new Date(date).getUTCDay()
  if (date < today || (day?.closed ?? weekday < 2)) return []

  const duration = 45
  const end = minutes(day?.closes ?? "20:00")
  const busy = bookings.map(b => ({ start: minutes(b.time), duration: b.duration }))
  const slots: string[] = []
  for (let t = minutes(day?.opens ?? "10:00"); t + duration <= end; t += duration) {
    if (date === today && t <= minutes(time)) continue
    if (busy.some(b => t < b.start + b.duration && b.start < t + duration)) continue
    slots.push(String(Math.floor(t / 60)).padStart(2, "0") + ":" + String(t % 60).padStart(2, "0"))
  }
  return slots
}
