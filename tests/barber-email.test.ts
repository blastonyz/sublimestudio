import { test } from "node:test"
import assert from "node:assert/strict"
import { POST } from "../app/api/bookings/route"
import { saveAdminBooking } from "../lib/booking-api"

test("avisos independientes al cliente y al barbero solo tras guardar", async t => {
  Object.assign(process.env, {
    NEXT_PUBLIC_SUPABASE_URL: "https://test.invalid", SUPABASE_SECRET_KEY: "mock",
    RESEND_API_KEY: "re_mock", EMAIL_FROM: "studio@example.com", AUTH_URL: "https://studio.example.com",
  })
  const id = "83428560-2522-41fc-8847-9df882451001"
  const input = {service_id:id,barber_id:"83428560-2522-41fc-8847-9df882451002",
    date:"2099-01-07",time:"10:00",name:"Cliente",email:"customer@example.com",whatsapp:"1122334455"}
  const request = (extra = {}) => new Request("https://test.invalid", {method:"POST",
    headers:{"x-vercel-forwarded-for":"192.0.2.23","x-forwarded-for":"192.0.2.24","user-agent":"Test   Browser"},
    body:JSON.stringify({...input,...extra})})
  const emails: {to:string;text:string}[] = []
  let fail = false
  let conflict = false
  let limited = false
  let banned = false
  let origin
  let recipient: string | null = "barber@example.com"
  let lookup
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    const path = new URL(url).pathname
    if (path === "/emails") {
      const mail = JSON.parse(String(init.body))
      emails.push(mail)
      if (fail && mail.to === recipient) throw new Error("offline")
      return Response.json({id})
    }
    if (path.endsWith("/rpc/reserve_online")) {
      origin = JSON.parse(String(init.body))
      if (conflict) return Response.json({code:"23P01"},{status:409})
      return Response.json(banned ? {banned:true} : limited ? {retry_after:7200} : {id})
    }
    if (path.endsWith("/rpc/booking_recipient")) {
      lookup = JSON.parse(String(init.body))
      return Response.json(recipient)
    }
    if (path.endsWith("/services")) return Response.json([{id}])
    if (path.endsWith("/barbers")) return Response.json([{name:"Leo"}])
    if (path.endsWith("/rpc/shop_day")) return Response.json({opens:"10:00",closes:"20:00",closed:false})
    if (path.endsWith("/bookings")) {
      if (conflict) return Response.json({code:"23P01"},{status:409})
      const result = {id,...input,status:"confirmed",...JSON.parse(String(init.body || "{}"))}
      return Response.json(init.method === "POST" && !("status" in JSON.parse(String(init.body))) ? result : [result])
    }
    throw new Error("unexpected request")
  })
  const short = await POST(request({whatsapp:"+54 387 123456"}))
  assert.equal(short.status,400)
  assert.equal(origin,undefined)
  const response = await POST(request())
  assert.deepEqual(await response.json(), {id,emailSent:true})
  assert.deepEqual(origin,{p_ip:"192.0.2.23",p_agent:"test browser",p_booking:input})
  limited = true
  const blocked = await POST(request({time:"10:45"}))
  assert.equal(blocked.status,429)
  assert.equal(blocked.headers.get("retry-after"),"7200")
  assert.equal(emails.length,2)
  limited = false
  banned = true
  assert.equal((await POST(request())).status,403)
  assert.equal(emails.length,2)
  banned = false
  assert.deepEqual(lookup,{p_booking:id,p_barber:input.barber_id,p_date:input.date,p_time:input.time})
  assert.deepEqual(emails.map(m=>m.to).sort(),["barber@example.com",input.email])
  const text = emails.find(m=>m.to===recipient)!.text
  assert.match(text,/07\/01\/2099 a las 10:00/)
  assert.ok(text.includes("https://studio.example.com/barbero"))
  assert.ok(!text.includes(input.email) && !text.includes(input.whatsapp))
  emails.length = 0
  await saveAdminBooking(request({status:"confirmed"}))
  await saveAdminBooking(request({status:"confirmed",name:"Cambio"}),id)
  await saveAdminBooking(request({status:"cancelled"}),id)
  assert.deepEqual(emails.map(m=>m.to),[recipient])
  await saveAdminBooking(request({status:"confirmed",time:"10:45"}),id)
  assert.equal(emails.length,2)
  fail = true
  assert.deepEqual(await (await POST(request())).json(),{id,emailSent:true})
  recipient = null
  emails.length = 0
  await POST(request())
  assert.deepEqual(emails.map(m=>m.to),[input.email])
  conflict = true
  assert.equal((await POST(request())).status,409)
  assert.equal(emails.length,1)
})
