import { z } from "zod"
import { validWhatsApp, whatsappHint } from "./whatsapp"
import type { Booking, Day } from "./types"

export const uuid = z.uuid()
export const adminBookingFilters = z.object({ barber_id: uuid.optional() })
export const availability = z.object({
  date: z.iso.date().refine(value => !value.startsWith("0000-")),
  service_id: uuid,
  barber_id: uuid,
})
const contact = availability.extend({
  time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  name: z.string().trim().min(1).max(100).regex(/^[^\r\n]+$/),
  email: z.string().trim().max(254).pipe(z.email()),
  whatsapp: z.string().trim().max(32).regex(/^\+?[\d ().-]+$/)
    .refine(value => /^\d{7,15}$/.test(value.replace(/\D/g, ""))),
}).strict()

export const booking = contact.extend({
  whatsapp: z.string().trim().refine(validWhatsApp, whatsappHint),
})

// El panel puede corregir y cancelar reservas históricas con teléfonos más cortos.
export const adminBooking = contact.extend({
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

const hour = booking.shape.time
const interval = z.strictObject({ from: hour, to: hour })
  .refine(range => minutes(range.to) - minutes(range.from) >= 45)
const daily = z.array(interval).max(2)
  .refine(ranges => ranges.length !== 2 || ranges[0].to <= ranges[1].from)
export const barberHours = z.strictObject({ week: z.array(daily.nullable()).length(7) })
type Week = z.infer<typeof barberHours>["week"]

export function slotsFor(
  date: string,
  day: Pick<Day, "opens" | "closes" | "closed"> | null,
  bookings: Pick<Booking, "time" | "duration">[], // solo confirmados de esa fecha y barbero
  now = new Date(),
  week?: Week,
) {
  const [today, time] = argentina.format(now).split(" ")
  const weekday = new Date(date).getUTCDay()
  if (date < today || (day?.closed ?? weekday < 2)) return []

  const duration = 45
  const opens = day?.opens ?? "10:00"
  const closes = day?.closes ?? "20:00"
  const ranges = week?.[(weekday + 6) % 7] ?? [{ from: opens, to: closes }]
  const busy = bookings.map(b => ({ start: minutes(b.time), duration: b.duration }))
  const slots: string[] = []
  for (const range of ranges) {
    const start = Math.max(minutes(opens), minutes(range.from))
    const end = Math.min(minutes(closes), minutes(range.to))
    for (let t = start; t + duration <= end; t += duration) {
      if (date === today && t <= minutes(time)) continue
      if (busy.some(b => t < b.start + b.duration && b.start < t + duration)) continue
      slots.push(String(Math.floor(t / 60)).padStart(2, "0") + ":" + String(t % 60).padStart(2, "0"))
    }
  }
  return slots
}
