import { test, expect } from "@playwright/test"
import { createServer } from "node:http"
import { once } from "node:events"

test.use({ channel:"chrome", baseURL:"http://127.0.0.1:3281" })

test("login, calendario, CRUD de productos y revocación", async ({ page }) => {
  test.setTimeout(90000)
  const id = "83428560-2522-41fc-8847-9df882451001"
  let role = "ADMIN"
  let products: object[] = []
  const server = createServer(async (req, res) => {
    res.setHeader("Content-Type", "application/json")
    const path = req.url?.split("?")[0]
    const send = (data: unknown) => res.end(JSON.stringify(data))
    if (path === "/auth/v1/token") {
      send({ user: { id, email:"test@example.com" }, access_token:"test-token",
        refresh_token:"test-refresh", token_type:"bearer", expires_in:3600 })
    } else if (path === "/rest/v1/user_roles" && req.headers.authorization === "Bearer test-token") {
      send({ role })
    } else if (path === "/rest/v1/products") {
      if (req.method === "GET") send(products)
      else {
        let body = ""
        for await (const chunk of req) body += chunk
        const row = { id, ...JSON.parse(body || "{}") }
        products = req.method === "DELETE" ? [] : [row]
        send(req.headers.accept?.includes("object") ? row : [row])
      }
    } else send([])
  })
  server.listen(3282,"127.0.0.1")
  await once(server,"listening")
  try {
    await page.goto("/login")
    await page.fill('[name="email"]',"test@example.com")
    await page.fill('[name="password"]',"test-password")
    await page.getByText("Ingresar",{exact:true}).click()
    await expect(page.locator(".fc")).toBeVisible({timeout:25000})
    await page.getByText("Productos",{exact:true}).click()
    await page.getByText("Nuevo producto").click()
    await page.fill('[name="name"]',"Remera")
    await page.fill('[name="price"]',"12000")
    await page.locator('dialog button[type="submit"]').click()
    await expect(page.getByText("Cambios guardados.")).toBeVisible()
    const api = page.request
    const url = "/api/admin/products/" + id
    const response = await api.patch(url, { data:{ ...products[0], name:"Nueva" } })
    expect(response.ok()).toBeTruthy()
    expect(products[0]).toMatchObject({ name:"Nueva" })
    expect((await api.delete(url)).ok()).toBeTruthy()
    expect(products).toHaveLength(0)
    role = "CUSTOMER"
    expect((await api.get("/api/admin/products")).status()).toBe(403)
  } finally {
    server.close()
    server.closeAllConnections()
  }
})
