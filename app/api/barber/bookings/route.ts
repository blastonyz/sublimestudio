import { auth, authConfigured } from "@/auth"
import { db } from "@/lib/db"
import { failure } from "@/lib/http"

export async function GET() {
  try {
    const user = authConfigured() ? (await auth())?.user : null
    if (user?.role !== "BARBER" || !user.id) return failure("Acceso restringido.", 403)
    const client = db()
    const rows = []
    while (true) {
      const { data, error } = await client.rpc("barber_schedule", { p_actor: user.id })
        .select("id,name,date,time,duration,status")
        .order("date").order("time").order("id").range(rows.length, rows.length + 499)
      if (error?.code === "PT403") return failure("Acceso restringido.", 403)
      if (error || !Array.isArray(data)) return failure("No pudimos consultar la agenda.", 503)
      if (!data.length) break
      rows.push(...data)
    }
    return Response.json(rows, { headers: { "Cache-Control": "private, no-store" } })
  } catch {
    return failure("No pudimos consultar la agenda.", 503)
  }
}
