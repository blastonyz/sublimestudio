import { test } from "node:test"
import assert from "node:assert/strict"
import { adminBooking, adminBookingFilters, availability, booking, slotsFor } from "../lib/booking"

const now = new Date("2026-01-01T00:00Z")

test("cada franja genera su propia grilla dentro del horario del local", () => {
  const week = [null,[{from:"09:00",to:"11:30"},{from:"16:00",to:"21:00"}],[],null,null,null,null]
  assert.deepEqual(slotsFor(tue,null,[],now,week),["10:00","10:45","16:00","16:45","17:30","18:15","19:00"])
  assert.deepEqual(slotsFor(tue,day,[],now,week),["09:15","10:00"])
  assert.deepEqual(slotsFor("2026-01-07",null,[],now,week),[])
  assert.deepEqual(slotsFor(tue,{...day,closed:true},[],now,week),[])
})
const tue = "2026-01-06"
const day = { opens: "09:15", closes: "11:00", closed: false }

test("el listado admin consulta todos los turnos o filtra por un UUID de barbero", () => {
  const barber_id = "83428560-2522-41fc-8847-9df882451002"
  assert.deepEqual(adminBookingFilters.parse({}), {})
  assert.deepEqual(adminBookingFilters.parse({ barber_id, status: "confirmed" }), { barber_id })
  for (const invalid of ["", "Oziel"]) {
    assert.equal(adminBookingFilters.safeParse({ barber_id: invalid }).success, false)
  }
})

test("martes a sábado de 10 a 20 con el servicio completo dentro del día", () => {
  for (let d = 4; d <= 10; d++) {
    const date = "2026-01-" + String(d).padStart(2, "0")
    const slots = slotsFor(date, null, [], now)
    assert.equal(slots.length, d < 6 ? 0 : 13)
    if (slots.length) assert.deepEqual([slots[0], slots.at(-1)], ["10:00", "19:00"])
  }
})

test("la excepción abre un domingo y define el origen de la grilla", () => {
  assert.deepEqual(slotsFor("2026-01-04", day, [], now), ["09:15", "10:00"])
  assert.deepEqual(slotsFor(tue, { ...day, closed: true }, [], now), [])
})

test("excluye intersecciones en ambos extremos y permite contigüidad", () => {
  const busy = [{ time: "11:00", duration: 45 }]
  assert.deepEqual(slotsFor(tue, null, busy, now).slice(0, 2), ["10:00", "12:15"])
  const historical = [{ time: "10:45", duration: 90 }]
  assert.deepEqual(slotsFor(tue, null, historical, now).slice(0, 2), ["10:00", "12:15"])
})

test("hora argentina, incluidos el minuto actual y el cambio de fecha UTC", () => {
  assert.equal(slotsFor(tue, null, [], new Date(tue + "T13:45Z"))[0], "11:30")
  assert.deepEqual(slotsFor(tue, null, [], new Date("2026-01-07T04:00Z")), [])
  assert.deepEqual(slotsFor(tue, { ...day, opens: "21:00", closes: "22:30" },
    [], new Date("2026-01-07T00:05Z")), ["21:45"])
})

test("WhatsApp argentino requiere diez dígitos nacionales con o sin prefijo", () => {
  for (const phone of ["3871234567","0387 123-4567","+54 (387) 123-4567","+5493871234567",
    "54 9 387 123 4567","11 1234 5678","3876 123456","(351) 123.4567"]) {
    assert.ok(booking.shape.whatsapp.safeParse(phone).success,phone)
  }
  for (const phone of ["123456","387123456","3876 12345","+54 387 123456","+549 387 12345",
    "+54 9 11 1234 56789","+1 387 123 4567","1234567890","387ABC1234567","+549123456"]) {
    assert.equal(booking.shape.whatsapp.safeParse(phone).success,false,phone)
  }
})

test("el formulario público valida contacto, fecha, hora e impide inyectar estado o duración", () => {
  const form = { date: tue, time: "10:00", service_id: "83428560-2522-41fc-8847-9df882451001",
    barber_id: "83428560-2522-41fc-8847-9df882451002", name: " Ana ", email: "ana@example.com", whatsapp: "+54 9 11 1234-5678" }
  for (const barber_id of [undefined, "", "Oziel"]) {
    const invalid = { ...form, barber_id }
    assert.equal(availability.safeParse(invalid).success, false)
    assert.equal(booking.safeParse(invalid).success, false)
    assert.equal(adminBooking.safeParse({ ...invalid, status: "confirmed" }).success, false)
  }
  const forged = { ...form, client_id: form.barber_id }
  assert.equal(booking.safeParse(forged).success, false)
  assert.equal(adminBooking.safeParse({ ...forged, status: "confirmed" }).success, false)
  assert.equal(availability.parse(form).barber_id, form.barber_id)
  assert.equal(booking.parse(form).name, "Ana")
  for (const invalid of [{ date: "2026-02-29" }, { time: "24:00" }, { service_id: "x" },
    { email: "ana" }, { name: " " }, { whatsapp: "123" }, { status: "cancelled" }, { duration: 1 }]) {
    assert.equal(booking.safeParse({ ...form, ...invalid }).success, false)
  }
  assert.equal(adminBooking.safeParse({ ...form, status: "cancelled", duration: 30 }).success, true)
})
