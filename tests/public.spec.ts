import { test, expect } from "@playwright/test"

const base = "http://127.0.0.1:3281"
test.use({ channel: "chrome", baseURL: base })

test("registro sin invitación y sin permisos desde el acceso del equipo", async ({ page }) => {
  await page.setViewportSize({width:390,height:844})
  let requests = 0
  await page.route("**/auth/v1/**", async route => {
    const url = new URL(route.request().url())
    expect(url.pathname).toBe("/auth/v1/signup")
    expect(url.searchParams.get("redirect_to")).toBe(base + "/login")
    const payload = route.request().postDataJSON()
    expect(payload.data).toEqual({name:"Leo Pérez"})
    expect(payload.email).toBe("leo@example.com")
    expect(payload.password).toBe("Password-local-2026")
    expect(payload.code_challenge).toBeTruthy()
    requests++
    return route.fulfill({json:{id:"83428560-2522-41fc-8847-9df882451001",email:payload.email}})
  })
  await page.goto("/login")
  await page.getByRole("link",{name:"Registrarse"}).click()
  await expect(page).toHaveURL(/modo=registro/)
  await page.getByLabel("Nombre y apellido").fill("Leo Pérez")
  await page.getByLabel("Correo electrónico").fill("Leo@Example.com")
  await page.locator('[name="password"]').fill("Password-local-2026")
  await page.locator('[name="repeat"]').fill("Password-local-2027")
  await page.getByRole("button",{name:"Crear cuenta"}).click()
  await expect(page.locator("form").getByRole("alert")).toContainText("no coinciden")
  expect(requests).toBe(0)
  await page.locator('[name="repeat"]').fill("Password-local-2026")
  await page.getByRole("button",{name:"Crear cuenta"}).click()
  await expect(page.getByRole("status")).toContainText("Revisá tu correo")
  expect(requests).toBe(1)
  await page.getByRole("link",{name:"Iniciar sesión"}).click()
  await expect(page.getByText("Ingresar",{exact:true})).toBeVisible()
  await page.goto("/login?code=mock")
  await expect(page).toHaveURL(base + "/login")
  expect((await page.request.get("/api/barber/hours")).status()).toBe(403)
})

test("recuperación por correo, cambio de contraseña y rechazo del enlace usado", async ({ page }) => {
  const user = { id:"83428560-2522-41fc-8847-9df882451001", email:"test@example.com" }
  let updates = 0
  let redirect = ""
  await page.route("**/auth/v1/**", route => {
    const request = route.request()
    const url = new URL(request.url())
    if (url.pathname.endsWith("/recover")) {
      expect(request.postDataJSON().email).toBe(user.email)
      expect(request.postDataJSON().code_challenge).toBeTruthy()
      redirect = url.searchParams.get("redirect_to") ?? ""
      return route.fulfill({json:{}})
    }
    if (url.pathname.endsWith("/token")) {
      expect(request.postDataJSON().code_verifier).toBeTruthy()
      return route.fulfill({json:{user,access_token:"mock",refresh_token:"mock",expires_in:3600,token_type:"bearer"}})
    }
    if (request.method() === "PUT") {
      expect(request.postDataJSON().password).toBe("Test-local-2026")
      updates++
    }
    return route.fulfill({json:user})
  })
  await page.goto("/login")
  await page.getByText("Olvidé mi contraseña").click()
  await expect(page).toHaveURL(/\/login\/recuperar$/)
  await page.waitForLoadState("networkidle")
  await page.getByLabel("Correo electrónico").fill(user.email)
  await page.getByText("Enviar enlace").click()
  await expect(page.getByRole("status")).toContainText("mismo navegador")
  expect(redirect).toBe(base + "/login/restablecer")
  for (const used of [false,true]) {
    await page.goto(redirect + "?code=mock")
    await page.fill('[name="password"]',"Test-local-2026")
    await page.fill('[name="repeat"]',"Test-local-2026")
    await page.getByText("Guardar contraseña").click()
    await expect(page.getByText(used ? /El enlace venció/ : /Contraseña guardada/)).toBeVisible()
    await expect(page).toHaveURL(/restablecer$/)
  }
  expect(updates).toBe(1)
})

test("activación con invitación de un solo uso", async ({ page }) => {
  const user = { id:"83428560-2522-41fc-8847-9df882451001", email:"test@example.com" }
  await page.route("**/auth/v1/**", route => {
    const path = new URL(route.request().url()).pathname
    if (path.endsWith("/verify")) {
      expect(route.request().postDataJSON()).toMatchObject({type:"invite",token_hash:"mock"})
      return route.fulfill({json:{ user, access_token:"mock", refresh_token:"mock", expires_in:3600, token_type:"bearer" }})
    }
    return route.fulfill({json:user})
  })
  await page.goto("/login/activar#token_hash=mock")
  await page.fill('[name="password"]',"Test-local-2026")
  await page.fill('[name="repeat"]',"Test-local-2026")
  await page.getByText("Guardar contraseña").click()
  await expect(page.getByText("Contraseña guardada")).toBeVisible()
  await expect(page).toHaveURL(/activar$/)
})

test("acceso privado y validación pública", async ({ request }) => {
  for (const path of ["bookings", "products", "services", "days", "barbers", "clients"]) {
    expect((await request.get("/api/admin/" + path)).status()).toBe(403)
    const status = ["clients", "services"].includes(path) ? 405 : 403
    expect((await request.post("/api/admin/" + path, {data:{}})).status()).toBe(status)
  }
  expect((await request.post("/api/bookings", { data: {} })).status()).toBe(400)
  expect((await request.get("/api/availability")).status()).toBe(400)
  const login = await request.get("/admin")
  expect(login.url()).toContain("/login")
})

for (const width of [390, 1440]) {
  test("reserva con conflicto y reintento en " + width, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 })
    const service = { name: "Corte", price: 15000, active: true, duration: 45, id: "83428560-2522-41fc-8847-9df882451001" }
    const primary = { id: "83428560-2522-41fc-8847-9df882451002", name: "Oziel", active: true, is_primary: true }
    const other = { ...primary, id: "83428560-2522-41fc-8847-9df882451003", name: "Leo", is_primary: false }
    const barbers = width === 390 ? [primary] : [primary, other]
    const chosen = barbers[barbers.length - 1]
    await page.route("**/api/barbers", route => route.fulfill({ json: barbers }))
    await page.route("**/api/services", route => route.fulfill({ json: [service] }))
    await page.route("**/api/products", route => route.fulfill({ json: [{...service,category:"remera",name:"Remera negra"}] }))
    let attempts = 0
    const queries: string[] = []
    await page.route("**/api/availability?*", route => {
      const params = new URL(route.request().url()).searchParams
      expect(params.get("service_id")).toBe(service.id)
      const id = params.get("barber_id") ?? ""
      queries.push(id)
      const slots = id !== chosen.id ? ["13:45"] : attempts ? ["15:15"] : ["14:30", "15:15"]
      return route.fulfill({ json: { slots } })
    })
    await page.route("**/api/bookings", route => {
      const body = route.request().postDataJSON()
      expect(body).toMatchObject({ service_id: service.id, barber_id: chosen.id, time: attempts ? "15:15" : "14:30" })
      expect(body).not.toHaveProperty("client_id")
      return ++attempts === 1 ? route.fulfill({ status:409, json:{error:"Ocupado"} }) :
        route.fulfill({status:201,json:{id:service.id,emailSent:false}})
    })
    await page.goto("/")
    await expect(page.getByRole("heading", { name: "Corte" })).toBeVisible()
    await expect(page.locator("#servicios")).toContainText("45 min")
    await expect(page.locator("#servicios")).toContainText("15.000")
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
    await page.screenshot({ path: "test-results/home-" + width + ".png" })
    await page.getByText("Remeras").click()
    await expect(page.getByText("Remera negra")).toBeVisible()
    await page.locator(".hero button").first().click()
    const dialog = page.getByRole("dialog")
    const picker = dialog.getByRole("group", { name: "Elegí tu barbero" })
    await expect(picker.getByRole("button", {name:primary.name})).toBeVisible()
    await expect(dialog).toContainText("Corte · 45 min")
    await expect(dialog).toContainText("15.000")
    await expect(dialog.getByRole("grid")).toHaveCount(0)
    expect(queries).toEqual([])
    await picker.getByRole("button", {name:primary.name}).click()
    await expect(dialog.getByRole("grid")).toBeVisible()
    if (barbers.length > 1) {
      await expect(dialog.getByText("13:45")).toBeVisible()
      await picker.getByRole("button", {name:other.name}).click()
    }
    await page.getByText("14:30",{exact:true}).click()
    expect(queries).toEqual(barbers.map(barber => barber.id))
    await expect(dialog).toContainText("Barbero: " + chosen.name)
    await page.fill('[name="name"]',"Ana Gómez")
    await page.fill('[name="email"]',"ana@example.com")
    await page.fill('[name="whatsapp"]',"+549 387 123456")
    await page.getByText("Confirmar turno").click()
    await expect(dialog.getByText(/10 dígitos nacionales/)).toBeVisible()
    expect(attempts).toBe(0)
    await page.fill('[name="whatsapp"]',width === 390 ? "+549 387 1234567" : "3876 123456")
    await page.getByText("Confirmar turno").click()
    await page.getByText("15:15",{exact:true}).click()
    expect(queries.at(-1)).toBe(chosen.id)
    await expect(page.locator('[name="name"]')).toHaveValue("Ana Gómez")
    await page.getByText("Confirmar turno").click()
    await expect(page.getByText("Turno confirmado",{exact:true})).toBeVisible()
    await expect(dialog).toContainText("Barbero: " + chosen.name)
    await page.getByRole("button", { name: "Listo" }).click()
    await expect(page.locator('header a[href="/login"]')).toHaveCount(0)
    const direct = page.locator("footer").getByRole("link", { name: "Ingresar", exact: true })
    await expect(direct).toBeVisible()
    await expect(direct).toHaveAttribute("href", "/login")
    await expect(page.locator("footer")).toHaveCSS("width", width + "px")
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
    await direct.click()
    await expect(page).toHaveURL(/\/login$/)
    await expect(page.getByLabel("Contraseña")).toBeVisible()
  })
}
