import { z } from "zod"
import { db } from "./db"
import { adminGuard, failure } from "./http"

const common = {
  name: z.string().trim().min(1).max(100),
  price: z.number().nonnegative().max(9999999999.99).multipleOf(0.01),
  active: z.boolean(),
}
const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/)
const schemas = {
  products: z.object({
    ...common,
    category: z.enum(["remera", "perfume"]),
    description: z.string().trim().max(2000).default(""),
    image_url: z.union([z.literal(""), z.url({ protocol: /^https$/ }), z.string().regex(/^\/[\w.-][\w./-]*$/)]).default(""),
  }),
  services: z.object({ ...common, duration: z.number().int().min(1).max(600) }),
  days: z.object({ date: z.iso.date(), opens: clock, closes: clock, closed: z.boolean() })
    .refine(day => day.closed || day.opens < day.closes),
}
type Table = keyof typeof schemas
type Context = { params: Promise<{ id: string }> }

function result({ data, error }: { data: unknown; error: {code: string} | null }, status = 200) {
  if (error) {
    if (error.code === "23505") return failure("Ya existe una excepción para esa fecha.", 409)
    if (error.code === "23503") return failure("Hay turnos asociados. Desactivá el servicio.", 409)
    if (["PT409", "P0001", "23514", "23P01"].includes(error.code)) return failure("Revisá los horarios y los turnos existentes.", 409)
    return failure("No se pudo completar la operación.", 503)
  }
  if (!data) return failure("Registro inexistente.", 404)
  return Response.json(data, { status, headers: { "Cache-Control": "no-store" } })
}

export function collection(table: Table, isPublic = false) {
  return async function GET() {
    if (!isPublic) {
      const denied = await adminGuard()
      if (denied) return denied
    }
    try {
      const query = db().from(table).select("*").order(table === "days" ? "date" : "name")
      if (isPublic) query.eq("active", true)
      const response = await query
      if (table === "days" && response.data) {
        for (const day of response.data) {
          day.opens = day.opens?.slice(0, 5) ?? "10:00"
          day.closes = day.closes?.slice(0, 5) ?? "20:00"
        }
      }
      return result(response)
    } catch { return failure("Catálogo temporalmente fuera de servicio.", 503) }
  }
}

export function mutation(table: Table) {
  return async function write(request: Request, context?: Context) {
    const denied = await adminGuard()
    if (denied) return denied
    const create = request.method === "POST"
    const id = (await context?.params)?.id
    if (!create && !z.uuid().safeParse(id).success) return failure("Identificador inválido.", 400)
    try {
      const source = db().from(table)
      if (request.method === "DELETE") {
        return result(await source.delete().eq("id", id!).select("id").maybeSingle())
      }
      const parsed = schemas[table].safeParse(await request.json().catch(() => null))
      if (!parsed.success) return failure("Revisá los datos ingresados.", 400)
      const values: Record<string, unknown> = parsed.data
      const change = create ? source.insert(values) : source.update(values).eq("id", id!)
      return result(await change.select().maybeSingle(), create ? 201 : 200)
    } catch { return failure("No se pudo guardar el cambio.", 503) }
  }
}
