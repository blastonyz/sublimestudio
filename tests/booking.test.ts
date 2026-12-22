import { test } from "node:test"
import assert from "node:assert/strict"
import { adminBooking, booking, slotsFor } from "../lib/booking"

const now = new Date("2026-01-01T00:00Z")
const tue = "2026-01-06"
const day = { opens: "09:15", closes: "11:00", closed: false }

test("martes a sábado de 10 a 20 con el servicio completo dentro del día", () => {
  for (let d = 4; d <= 10; d++) {
    const date = "2026-01-" + String(d).padStart(2, "0")
    const slots = slotsFor(date, 45, null, [], now)
    assert.equal(slots.length, d < 6 ? 0 : 19)
    if (slots.length) assert.deepEqual([slots[0], slots.at(-1)], ["10:00", "19:00"])
  }
})

test("la excepción abre un domingo y define el origen de la grilla", () => {
  assert.deepEqual(slotsFor("2026-01-04", 45, day, [], now), ["09:15", "09:45", "10:15"])
  assert.deepEqual(slotsFor(tue, 30, { ...day, closed: true }, [], now), [])
})

test("excluye intersecciones en ambos extremos y permite contigüidad", () => {
  const busy = [{ time: "11:00", duration: 45 }]
  assert.deepEqual(slotsFor(tue, 60, null, busy, now).slice(0, 2), ["10:00", "12:00"])
  assert.equal(slotsFor(tue, 60, null, [{ time: "11:00", duration: 60 }], now)[1], "12:00")
})

test("hora argentina, incluidos el minuto actual y el cambio de fecha UTC", () => {
  assert.equal(slotsFor(tue, 30, null, [], new Date(tue + "T13:30Z"))[0], "11:00")
  assert.deepEqual(slotsFor(tue, 30, null, [], new Date("2026-01-07T04:00Z")), [])
  assert.deepEqual(slotsFor(tue, 30, { ...day, opens: "21:00", closes: "22:00" },
    [], new Date("2026-01-07T00:05Z")), ["21:30"])
})

test("el formulario público valida contacto, fecha, hora e impide inyectar estado o duración", () => {
  const form = { date: tue, time: "10:00", service_id: "83428560-2522-41fc-8847-9df882451001",
    name: " Ana ", email: "ana@example.com", whatsapp: "+54 9 11 1234-5678" }
  assert.equal(booking.parse(form).name, "Ana")
  for (const invalid of [{ date: "2026-02-29" }, { time: "24:00" }, { service_id: "x" },
    { email: "ana" }, { name: " " }, { whatsapp: "123" }, { status: "cancelled" }, { duration: 1 }]) {
    assert.equal(booking.safeParse({ ...form, ...invalid }).success, false)
  }
  assert.equal(adminBooking.safeParse({ ...form, status: "cancelled", duration: 30 }).success, true)
})
