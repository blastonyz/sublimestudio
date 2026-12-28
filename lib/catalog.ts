import { z } from "zod"
import { db } from "./db"
import { adminGuard, failure } from "./http"

export const common = {
  name: z.string().trim().min(1).max(100),
  price: z.number().nonnegative().max(9999999999.99).multipleOf(0.01),
  active: z.boolean(),
}
const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/)
const schemas = {
  services: z.object({ price: common.price }).strict(),
  barbers: z.strictObject({
    name: common.name, active: common.active,
    notification_email: z.string().trim().max(254).pipe(z.email()).nullish(),
  }),
  days: z.object({ date: z.iso.date(), opens: clock, closes: clock, closed: z.boolean() })
    .refine(day => day.closed || day.opens < day.closes),
}
type Table = keyof typeof schemas
type Context = { params: Promise<{ id: string }> }

function result({ data, error }: { data: unknown; error: {code: string} | null }, status = 200, table?: Table) {
  if (error) {
    if (table === "barbers") {
      if (error.code === "23505") return failure("Ya existe un barbero con ese nombre.", 409)
      if (error.code === "23503") return failure("No se pudo desvincular al barbero. Revisá la migración delete-barber.sql.", 409)
      if (error.code === "23514") return failure("El barbero principal debe permanecer activo.", 409)
    }
    if (error.code === "23505") return failure("Ya existe una excepción para esa fecha.", 409)
    if (error.code === "23503") return failure("Hay turnos asociados. Desactivá el servicio.", 409)
    if (["PT409", "P0001", "23514", "23P01"].includes(error.code)) return failure("Revisá los horarios y los turnos existentes.", 409)
    return failure("No se pudo completar la operación.", 503)
  }
  if (!data) return failure("Registro inexistente.", 404)
  return Response.json(data, { status, headers: { "Cache-Control": "no-store" } })
}

export function collection(table: Table | "products", isPublic = false) {
  return async function GET() {
    if (!isPublic) {
      const denied = await adminGuard()
      if (denied) return denied
    }
    try {
      const source = db().from(table)
      if (table === "barbers") {
        const barbers = source.select(isPublic ? "id,name,active,is_primary" : "id,name,active,is_primary,notification_email")
          .order("is_primary", { ascending: false }).order("name")
        if (isPublic) barbers.eq("active", true)
        return result(await barbers)
      }
      const query = source.select("*")
      if (table === "services") query.eq("is_haircut", true)
      query.order(table === "days" ? "date" : "name")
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
        const deletion = source.delete().eq("id", id!)
        if (table === "barbers") deletion.eq("is_primary", false)
        return result(await deletion.select("id").maybeSingle(), 200, table)
      }
      const parsed = schemas[table].safeParse(await request.json().catch(() => null))
      if (!parsed.success) return failure("Revisá los datos ingresados.", 400)
      const values: Record<string, unknown> = parsed.data
      const change = create ? source.insert(values) : source.update(values).eq("id", id!)
      if (table === "services") change.eq("is_haircut", true)
      return result(await change.select().maybeSingle(), create ? 201 : 200, table)
    } catch { return failure("No se pudo guardar el cambio.", 503) }
  }
}
