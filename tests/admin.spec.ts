import { test, expect, type Page } from "@playwright/test"
import { createServer } from "node:http"
import { once } from "node:events"
import sharp from "sharp"

test.use({ channel:"chrome", baseURL:"http://127.0.0.1:3281" })

async function socketFor(page: Page, user: string, token: string) {
  let publish: ((kind:string) => void) | undefined
  await page.addInitScript(() => {
    Object.defineProperty(window, "Notification", {value:class {
      static async requestPermission() { return "granted" }
      constructor(_title: string, options: NotificationOptions) {
        document.body.dataset.alertText = options.body
      }
      close() {}
    }})
    const original = OscillatorNode.prototype.start
    OscillatorNode.prototype.start = function(time) {
      document.body.dataset.chimes = String(Number(document.body.dataset.chimes ?? 0) + 1)
      original.call(this,time)
    }
  })
  await page.routeWebSocket("**/realtime/v1/websocket**", socket => {
    socket.onMessage(message => {
      const packet = JSON.parse(message.toString())
      const {topic,ref,event,payload} = packet
      if (event === "phx_join") {
        expect(topic).toBe("realtime:agenda:" + user)
        expect(payload.config.private).toBe(true)
        expect(payload.access_token).toBe(token)
        publish = kind => socket.send(JSON.stringify({topic,event:"broadcast",ref:null,
          payload:{type:"broadcast",event:"booking",payload:{kind,date:"2099-02-03",time:"16:45"}}}))
      }
      socket.send(JSON.stringify({topic,ref,event:"phx_reply",payload:{status:"ok",response:{}}}))
    })
  })
  return async (kind:string) => {
    await expect(page.getByText("En vivo",{exact:true})).toBeVisible()
    publish!(kind)
  }
}

test("login, calendario, CRUD de productos y revocación", async ({ page }) => {
  test.setTimeout(90000)
  const id = "83428560-2522-41fc-8847-9df882451001"
  let role = "ADMIN"
  const staff = "42f4766e-1f87-4588-99ad-4e61973ef909"
  let assigned = false
  let released = false
  let banned = false
  let shop = Array.from({length:7},(_,i)=>({opens:"10:00",closes:"20:00",closed:i===0 || i===6}))
  let removed: { id:string; name:string } | undefined
  let week = Array(7).fill(null)
  let products: object[] = []
  const barbers = [{ id, name:"Oziel", active:true, is_primary:true }]
  const haircut = { id, name:"Corte", price:18000, active:true, duration:45, is_haircut:true }
  const server = createServer(async (req, res) => {
    res.setHeader("Content-Type", "application/json")
    const path = req.url?.split("?")[0]
    const send = (data: unknown) => res.end(JSON.stringify(data))
    if (path === "/auth/v1/invite") {
      const url = new URL(req.url!, "http://localhost")
      expect(url.searchParams.get("redirect_to")).toBe("http://127.0.0.1:3281/login/activar")
      let body = ""
      for await (const chunk of req) body += chunk
      expect(JSON.parse(body).email).toBe("staff@example.com")
      send({id:staff,email:"staff@example.com"})
    } else if (path === "/auth/v1/token") {
      let body = ""
      for await (const chunk of req) body += chunk
      const {email} = JSON.parse(body)
      const employee = email === "staff@example.com"
      send({ user: { id:employee ? staff : id, email }, access_token:employee ? "staff-token" : "test-token",
        refresh_token:"test-refresh", token_type:"bearer", expires_in:3600 })
    } else if (path === "/rest/v1/user_roles" && req.headers.authorization === "Bearer staff-token") {
      send({role:assigned ? "BARBER" : "CUSTOMER"})
    } else if (path === "/rest/v1/shop_hours") {
      send(shop)
    } else if (path === "/rest/v1/rpc/save_shop_hours") {
      let body = ""
      for await (const chunk of req) body += chunk
      shop = JSON.parse(body).p_week
      send(null)
    } else if (path === "/rest/v1/booking_bans") {
      if (req.method === "DELETE") banned = false
      send(banned ? [{id,ip:"192.0.2.3",user_agent:"test browser",created_at:"2026-12-21T12:00Z"}] : [])
    } else if (path === "/rest/v1/rpc/ban_booking_origin") {
      let body = ""
      for await (const chunk of req) body += chunk
      expect(JSON.parse(body).p_booking).toBe(id)
      banned = true
      send(null)
    } else if (path === "/rest/v1/rpc/list_booking_limits") {
      send(released ? [] : [{booking_id:id,ip:"192.0.2.3",user_agent:"test browser",name:"Leo",
        reserved_at:"2026-12-21T12:00Z",expires_at:"2026-12-28T12:00Z",blocked_at:"2026-12-22T12:00Z"}])
    } else if (path === "/rest/v1/booking_limits" && req.method === "DELETE") {
      expect(new URL(req.url!, "http://localhost").searchParams.get("booking_id")).toBe("eq."+id)
      released = true
      send([])
    } else if (path?.startsWith("/rest/v1/rpc/")) {
      let body = ""
      for await (const chunk of req) body += chunk
      const args = JSON.parse(body)
      if (path.endsWith("/barber_hours")) {
        expect(args.p_actor).toBe(staff)
        if (args.p_week) week = args.p_week
        send(week)
      } else if (path.endsWith("/barber_schedule")) {
        expect(args).toEqual({p_actor:staff})
        const offset = new URL(req.url!, "http://localhost").searchParams.get("offset")
        const date = new Intl.DateTimeFormat("sv-SE",{timeZone:"America/Argentina/Buenos_Aires"}).format(new Date())
        send(offset === "0" ? [{id,name:"Cliente propio",date,time:"10:00",duration:45,status:"confirmed"}] : [])
      } else {
        expect(args.p_actor).toBe(id)
        if (path.endsWith("/barber_directory")) {
          send({
            barbers:[{...barbers[0],user_id:assigned ? staff : null,email:assigned ? "staff@example.com" : null}],
            accounts:assigned ? [] : [{user_id:staff,email:"staff@example.com",role:"CUSTOMER",verified:true}],
          })
        } else {
          expect(args.p_barber).toBe(id)
          assigned = path.endsWith("/link_barber_account")
          expect(args.p_user).toBe(staff)
          send(null)
        }
      }
    } else if (path === "/rest/v1/user_roles" && req.headers.authorization === "Bearer test-token") {
      send({ role })
    } else if (path === "/rest/v1/barbers") {
      if (req.method === "GET") send(barbers)
      else if (req.method === "DELETE") {
        const params = new URL(req.url!, "http://localhost").searchParams
        expect(params.get("is_primary")).toBe("eq.false")
        expect(params.get("id")).toBe("eq." + barbers[1].id)
        removed = barbers.pop()
        send([{id:removed!.id}])
      } else {
        let body = ""
        for await (const chunk of req) body += chunk
        const added = { ...JSON.parse(body), id:"83428560-2522-41fc-8847-9df882451002", is_primary:false }
        barbers.push(added)
        send([added])
      }
    } else if (path === "/rest/v1/clients") {
      const offset = new URL(req.url!, "http://localhost").searchParams.get("offset")
      send(offset === "0" ? [{id,name:"Ana Gómez",email:"ana@example.com",whatsapp:"1122334455"}] : [])
    } else if (path === "/rest/v1/bookings") {
      const offset = new URL(req.url!, "http://localhost").searchParams.get("offset")
      const history = removed ? [...barbers,removed] : barbers
      send(offset === "0" ? history.map((barber,index) => ({
        id:barber.id, barber_id:barber === removed ? null : barber.id,
        former_barber_name:barber === removed ? barber.name : null, client_id:id, service_id:id, status:"confirmed",
        name:"Cliente " + index, email:"client@example.com", whatsapp:"1122334455",
        date:"2099-01-06", time:"10:00", duration:45,
      })) : [])
    } else if (path === "/rest/v1/services") {
      if (req.method === "PATCH") {
        let body = ""
        for await (const chunk of req) body += chunk
        Object.assign(haircut, JSON.parse(body))
      }
      send([haircut])
    } else if (path === "/rest/v1/products") {
      if (req.method === "GET") send(products)
      else {
        let body = ""
        for await (const chunk of req) body += chunk
        const row = { id, image_url:"", ...products[0], ...JSON.parse(body || "{}") }
        products = req.method === "DELETE" ? [] : [row]
        send(req.headers.accept?.includes("object") ? row : [row])
      }
    } else send([])
  })
  server.listen(3282,"127.0.0.1")
  await once(server,"listening")
  try {
    expect((await page.request.get("/api/realtime")).status()).toBe(403)
    const adminAlert = await socketFor(page,id,"test-token")
    await page.goto("/login")
    await page.fill('[name="email"]',"test@example.com")
    await page.fill('[name="password"]',"test-password")
    await page.getByText("Ingresar",{exact:true}).click()
    await expect(page.locator(".fc")).toBeVisible({timeout:25000})
    await adminAlert("created")
    await expect(page.getByText("Nuevo turno · 03/02/2099 · 16:45")).toBeVisible()
    await page.getByLabel("Descartar aviso").click()
    await page.getByRole("link",{name:"Bloqueos"}).click()
    await expect(page.getByText("IP 192.0.2.3")).toBeVisible()
    await page.getByText("User-Agent",{exact:true}).click()
    await expect(page.getByText("test browser")).toBeVisible()
    await page.getByText("Bloquear permanentemente",{exact:true}).click()
    await page.getByRole("button",{name:"Confirmar bloqueo"}).click()
    await expect(page.getByText("Bloqueo permanente activo")).toBeVisible()
    await page.getByRole("button",{name:"Liberar cupo"}).click()
    await expect(page.getByText("No hay reservas web con un límite vigente.")).toBeVisible()
    await page.getByRole("button",{name:"Levantar bloqueo"}).click()
    await expect(page.getByText("No hay bloqueos permanentes.")).toBeVisible()
    await page.getByText("Volver al panel").click()
    await page.getByRole("button",{name:"Horarios",exact:true}).click()
    const monday = page.getByRole("group",{name:"Lunes"})
    await monday.getByRole("checkbox").check()
    await monday.getByLabel("Desde").fill("09:15")
    await page.getByText("Guardar semana").click()
    await expect(page.getByText("Horarios generales guardados.")).toBeVisible()
    expect(shop[0]).toEqual({opens:"09:15",closes:"20:00",closed:false})
    await page.getByRole("button",{name:"Barberos",exact:true}).click()
    await page.getByRole("button",{name:"Nuevo barbero"}).click()
    await page.fill('dialog [name="name"]',"Leo")
    await page.getByLabel(/Correo para avisos/).fill("leo@example.com")
    await page.locator('dialog button[type="submit"]').click()
    await expect(page.getByText("Leo",{exact:true})).toBeVisible()
    expect(barbers[1]).toMatchObject({notification_email:"leo@example.com"})
    await page.getByRole("button",{name:"Turnos",exact:true}).click()
    await page.getByRole("button",{name:"Lista",exact:true}).click()
    await expect(page.getByText("Cliente 0")).toBeVisible()
    await expect(page.getByText("Cliente 1")).toBeVisible()
    await page.getByLabel("Filtrar por barbero").selectOption({label:"Leo"})
    await expect(page.getByText("Cliente 0")).toHaveCount(0)
    await expect(page.getByText("Cliente 1")).toBeVisible()
    await page.getByRole("button",{name:"Barberos",exact:true}).click()
    await page.getByText("Leo",{exact:true}).click()
    await page.getByRole("button",{name:"Eliminar",exact:true}).click()
    await page.getByRole("button",{name:"Sí, eliminar"}).click()
    await expect(page.getByText("Registro eliminado.")).toBeVisible()
    await page.getByRole("button",{name:"Turnos",exact:true}).click()
    await page.getByRole("button",{name:"Lista",exact:true}).click()
    await page.getByLabel("Filtrar por barbero").selectOption("unassigned")
    await page.getByText("Cliente 1").click()
    await expect(page.locator("dialog select[name=barber_id]")).toHaveValue("")
    await expect(page.locator("dialog option:checked").first()).toContainText("Antes Leo")
    await page.getByRole("button",{name:"Cerrar",exact:true}).click()
    await page.getByRole("button",{name:"Servicios",exact:true}).click()
    await page.getByText("Corte",{exact:true}).click()
    await page.fill('dialog [name="price"]',"19500")
    await page.locator('dialog button[type="submit"]').click()
    await expect(page.getByText(/19.500/)).toBeVisible()
    expect(haircut.price).toBe(19500)
    await page.getByRole("button",{name:"Clientes",exact:true}).click()
    await page.getByRole("searchbox").fill("gomez")
    await expect(page.getByText("ana@example.com")).toBeVisible()
    await page.getByRole("searchbox").fill("otro")
    await expect(page.getByText("Sin resultados.")).toBeVisible()
    await page.getByText("Productos",{exact:true}).click()
    await page.getByText("Nuevo producto").click()
    await page.fill('[name="name"]',"Remera")
    await page.fill('[name="price"]',"12000")
    const photo = page.locator('dialog input[type=file]')
    await photo.setInputFiles({name:"invalid.txt",mimeType:"text/plain",buffer:Buffer.from("test")})
    await expect(page.locator('dialog button[type="submit"]')).toBeDisabled()
    const sample = await sharp({ create: { width: 20, height: 20, channels: 3, background:"#cca555" } }).png().toBuffer()
    await photo.setInputFiles({name:"test.png",mimeType:"image/png",buffer:sample})
    await expect(page.getByAltText("Vista previa de la foto del producto")).toBeVisible()
    const live = process.env.TEST_CLOUDINARY === "1"
    if (!live) await page.getByRole("button",{name:"Quitar foto"}).click()
    await page.locator('dialog button[type="submit"]').click()
    await expect(page.getByText("Cambios guardados.")).toBeVisible({timeout:30000})
    const api = page.request
    const url = "/api/admin/products/" + id
    const original = (await (await api.get("/api/products")).json())[0]
    if (live) {
      expect(original.image_url).toMatch(/^\/api\/products\/images\/[a-f0-9-]+$/)
      const image = await api.get(original.image_url)
      expect(image.headers()["content-type"]).toBe("image/webp")
      expect((await sharp(await image.body()).metadata()).width).toBe(20)
    }
    const data = { name:"Nueva",category:"remera",description:"",price:12000,active:true }
    const invalid = await api.patch(url,{ multipart:{product:JSON.stringify(data),
      image:{name:"fake.png",mimeType:"image/png",buffer:Buffer.from("invalid")} } })
    expect(invalid.status()).toBe(400)
    const response = await api.patch(url, { data })
    expect(response.ok()).toBeTruthy()
    expect(products[0]).toMatchObject({ name:"Nueva", image_url:original.image_url })
    if (live) {
      const replacement = await api.patch(url,{ multipart:{product:JSON.stringify(data),
        image:{name:"replacement.png",mimeType:"image/png",buffer:sample} } })
      expect(replacement.ok()).toBeTruthy()
      expect((await replacement.json()).image_url).not.toBe(original.image_url)
    }
    expect((await api.delete(url)).ok()).toBeTruthy()
    expect(products).toHaveLength(0)
    await page.getByRole("link",{name:"Accesos"}).click()
    await page.locator("#invitar input").fill("staff@example.com")
    await page.getByText("Enviar invitación").click()
    await expect(page.getByText(/Invitación enviada/)).toBeVisible()
    expect((await api.get("/api/barber/hours")).status()).toBe(403)
    await page.getByLabel("Cuenta registrada").selectOption(staff)
    await page.locator('[name="barber_id"]').selectOption(id)
    await page.getByText("Autorizar acceso").click()
    await expect(page.getByText("staff@example.com")).toBeVisible()
    const barber = await page.context().browser()!.newPage({baseURL:"http://127.0.0.1:3281"})
    const staffAlert = await socketFor(barber,staff,"staff-token")
    await barber.goto("/login")
    await barber.fill('[name="email"]',"staff@example.com")
    await barber.fill('[name="password"]',"test-password")
    await barber.getByText("Ingresar",{exact:true}).click()
    await expect(barber).toHaveURL(/\/barbero$/)
    await expect(barber.locator(".fc")).toBeVisible()
    await expect(barber.getByTestId("barber-booking")).toContainText("Cliente propio")
    await expect(barber.getByText("Productos")).toHaveCount(0)
    await barber.getByRole("button",{name:"Sonido"}).click()
    await expect(barber.locator("body")).toHaveAttribute("data-chimes","1")
    const sync = barber.waitForResponse("**/api/barber/bookings")
    await staffAlert("rescheduled")
    await expect(barber.getByText("Turno reprogramado · 03/02/2099 · 16:45")).toBeVisible()
    await expect(barber.locator("body")).toHaveAttribute("data-chimes","2")
    expect((await sync).status()).toBe(200)
    await barber.getByRole("button",{name:"Sonido"}).click()
    await barber.getByRole("button",{name:"Avisos"}).click()
    await expect(barber.getByRole("button",{name:"Avisos"})).toHaveAttribute("aria-pressed","true")
    await barber.evaluate(() => Object.defineProperty(document,"hidden",{value:true,configurable:true}))
    await staffAlert("cancelled")
    await expect(barber.locator("body")).toHaveAttribute("data-alert-text","Turno cancelado · 03/02/2099 · 16:45")
    await expect(barber.getByText("Turno cancelado · 03/02/2099 · 16:45")).toBeVisible()
    await expect(barber.locator("body")).toHaveAttribute("data-chimes","2")
    expect((await barber.request.post("/api/admin/access/invite",{data:{email:"otro@example.com"}})).status()).toBe(403)
    expect((await barber.request.put("/api/barber/hours",{data:{week,barber_id:id}})).status()).toBe(400)
    await barber.setViewportSize({width:390,height:850})
    await barber.locator("#hours-1").selectOption("custom")
    await barber.locator("#hours-2").selectOption("closed")
    await barber.getByText("Agregar tramo").click()
    await barber.getByTestId("hours-1-1-from").fill("13:00")
    await barber.getByTestId("hours-1-1-to").fill("19:00")
    await expect(barber.getByTestId("hours-save")).toBeDisabled()
    await barber.getByTestId("hours-1-1-from").fill("16:00")
    await barber.getByTestId("hours-save").click()
    await expect(barber.getByText("Horarios guardados.")).toBeVisible()
    expect(week[1]).toEqual([{from:"10:00",to:"14:00"},{from:"16:00",to:"19:00"}])
    expect(week[2]).toEqual([])
    await barber.reload()
    await expect(barber.getByTestId("hours-1-1-from")).toHaveValue("16:00")
    expect(await barber.getByTestId("barber-hours").evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
    const own = await barber.request.get("/api/barber/bookings?barber_id=" + staff)
    expect(await own.json()).toMatchObject([{name:"Cliente propio"}])
    for (const section of ["access","bookings","days","products","services","clients","barbers","shop-hours"]) {
      expect((await barber.request.get("/api/admin/"+section)).status()).toBe(403)
    }
    expect((await barber.request.post("/api/admin/access",{data:{email:"staff@example.com",barber_id:id}})).status()).toBe(403)
    expect((await barber.request.delete("/api/admin/bookings/"+id)).status()).toBe(403)
    expect((await barber.request.post("/api/barber/bookings",{data:{}})).status()).toBe(405)
    await barber.goto("/admin/bloqueos")
    await expect(barber).toHaveURL(/\/barbero$/)
    await expect(barber.getByText("IP 192.0.2.3")).toHaveCount(0)
    await barber.goto("/admin/accesos")
    await expect(barber).toHaveURL(/\/barbero$/)
    page.once("dialog", dialog => dialog.accept())
    await page.getByText("Revocar acceso").click()
    await expect(page.getByText("Acceso revocado.")).toBeVisible()
    await expect(page.getByLabel("Cuenta registrada")).toContainText("staff@example.com")
    expect((await barber.request.get("/api/barber/bookings")).status()).toBe(403)
    expect((await barber.request.get("/api/realtime")).status()).toBe(403)
    expect((await barber.request.put("/api/barber/hours",{data:{week}})).status()).toBe(403)
    await barber.getByRole("button",{name:"Actualizar"}).click()
    await expect(barber.getByTestId("barber-calendar")).toHaveCount(0)
    await barber.close()
    role = "CUSTOMER"
    expect((await api.get("/api/admin/clients")).status()).toBe(403)
    expect((await api.get("/api/admin/products")).status()).toBe(403)
  } finally {
    server.close()
    server.closeAllConnections()
  }
})
