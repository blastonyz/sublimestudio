import { test, expect } from "@playwright/test"

const base = "http://127.0.0.1:3281"
test.use({ channel: "chrome", baseURL: base })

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
  for (const path of ["bookings", "products", "services", "days"]) {
    expect((await request.get("/api/admin/" + path)).status()).toBe(403)
    expect((await request.post("/api/admin/" + path, {data:{}})).status()).toBe(403)
  }
  expect((await request.post("/api/bookings", { data: {} })).status()).toBe(400)
  expect((await request.get("/api/availability")).status()).toBe(400)
  const login = await request.get("/admin")
  expect(login.url()).toContain("/login")
})

for (const width of [390, 1440]) {
  test("reserva con conflicto y reintento en " + width, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 })
    const service = { name: "Corte", price: 15000, active: true, duration: 30, id: "83428560-2522-41fc-8847-9df882451001" }
    await page.route("**/api/services", route => route.fulfill({ json: [service] }))
    await page.route("**/api/products", route => route.fulfill({ json: [{...service,category:"remera",name:"Remera negra"}] }))
    await page.route("**/api/availability?*", route => route.fulfill({ json: { slots: ["14:30","15:00"] } }))
    let attempts = 0
    await page.route("**/api/bookings", route => {
      expect(route.request().postDataJSON().service_id).toBe(service.id)
      return ++attempts === 1 ? route.fulfill({ status:409, json:{error:"Ocupado"} }) :
        route.fulfill({status:201,json:{id:service.id,emailSent:false}})
    })
    await page.goto("/")
    await expect(page.getByText("Servicios").last()).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
    await page.screenshot({ path: "test-results/home-" + width + ".png" })
    await page.getByText("Remeras").click()
    await expect(page.getByText("Remera negra")).toBeVisible()
    await page.locator(".hero button").first().click()
    await page.getByText("14:30",{exact:true}).click()
    await page.fill('[name="name"]',"Ana Gómez")
    await page.fill('[name="email"]',"ana@example.com")
    await page.fill('[name="whatsapp"]',"+5491112345678")
    await page.getByText("Confirmar turno").click()
    await page.getByText("15:00",{exact:true}).click()
    await expect(page.locator('[name="name"]')).toHaveValue("Ana Gómez")
    await page.getByText("Confirmar turno").click()
    await expect(page.getByText("Turno confirmado",{exact:true})).toBeVisible()
    await page.getByRole("button", { name: "Listo" }).click()
    await page.getByRole("link", { name: "Iniciar sesión" }).click()
    await expect(page).toHaveURL(/\/login$/)
    await expect(page.getByLabel("Contraseña")).toBeVisible()
  })
}
