import { test, expect } from "@playwright/test"

const base = "http://127.0.0.1:3281"
test.use({ channel: "chrome", baseURL: base })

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
  })
}
