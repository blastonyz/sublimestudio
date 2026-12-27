import { db } from "@/lib/db"
import { adminGuard, failure } from "@/lib/http"
import type { Client } from "@/lib/types"

export async function GET() {
  const denied = await adminGuard()
  if (denied) return denied
  try {
    const client = db()
    const rows: Client[] = []
    while (true) {
      const { data, error } = await client.from("clients").select("id,name,email,whatsapp")
        .order("name").order("id").range(rows.length, rows.length + 499)
      if (error) return failure("No pudimos consultar los clientes.", 503)
      if (!data.length) break
      rows.push(...data)
    }
    return Response.json(rows, { headers: { "Cache-Control": "private, no-store" } })
  } catch {
    return failure("No pudimos consultar los clientes.", 503)
  }
}
