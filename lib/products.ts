import { z } from "zod"
import { common } from "./catalog"
import { db } from "./db"
import { adminGuard, failure } from "./http"
import { configured, prepareImage, removeImage, uploadImage } from "./product-images"

const product = z.object({
  ...common,
  category: z.enum(["remera", "perfume"]),
  description: z.string().trim().max(2000).default(""),
  image_url: z.string().optional(),
})

async function readProduct(request: Request) {
  if (!request.headers.get("content-type")?.startsWith("multipart/form-data")) {
    return { input: await request.json().catch(() => null), file: null }
  }
  const form = await request.formData().catch(() => null)
  const raw = form?.get("product")
  const file = form?.get("image")
  if (typeof raw !== "string" || !(file instanceof File)) return null
  try {
    return { input: JSON.parse(raw), file }
  } catch {
    return null
  }
}

export async function writeProduct(request: Request, id?: string) {
  const denied = await adminGuard()
  if (denied) return denied
  if (request.headers.get("sec-fetch-site") === "cross-site") return failure("Origen inválido.", 403)
  if (id !== undefined && !z.uuid().safeParse(id).success) return failure("Identificador inválido.", 400)
  if (Number(request.headers.get("content-length")) > 4 * 1024 * 1024 + 65536) {
    return failure("La imagen supera los 4 MB.", 413)
  }

  try {
    const client = db()
    const products = () => client.from("products")
    let previous = ""
    if (id) {
      const { data, error } = await products().select("image_url").eq("id", id).maybeSingle()
      if (error) return failure("No pudimos consultar el producto.", 503)
      if (!data) return failure("Producto inexistente.", 404)
      previous = data.image_url ?? ""
      if (request.method === "DELETE") {
        const deleted = await products().delete().eq("id", id).eq("image_url", previous).select("id").maybeSingle()
        if (deleted.error) return failure("No pudimos eliminar el producto.", 503)
        if (!deleted.data) return failure("El producto cambió. Actualizá la lista.", 409)
        await removeImage(previous)
        return Response.json(deleted.data)
      }
    }

    const body = await readProduct(request)
    const parsed = product.safeParse(body?.input)
    if (!body || !parsed.success) return failure("Revisá los datos del producto.", 400)
    const values = parsed.data
    // Las referencias las crea el servidor. Una edición puede conservar o quitar la anterior.
    if (values.image_url && values.image_url !== previous) return failure("Seleccioná un archivo de imagen.", 400)
    let uploaded: string | undefined
    if (body.file) {
      const bytes = await prepareImage(body.file)
      if (!bytes) return failure("Usá una imagen JPG, PNG o WebP válida de hasta 4 MiB.", 400)
      if (!configured()) return failure("Falta configurar Cloudinary.", 503)
      try {
        uploaded = await uploadImage(bytes)
      } catch {
        return failure("No pudimos subir la foto. Intentá de nuevo.", 502)
      }
      values.image_url = uploaded
    }
    const change = id
      ? products().update(values).eq("id", id).eq("image_url", previous)
      : products().insert(values)
    const { data, error } = await change.select().maybeSingle()
    if (error || !data) {
      // Un fallo de red puede ocurrir después del commit. Confirmar antes de borrar.
      if (uploaded) {
        const check = await products().select("id").eq("image_url", uploaded).maybeSingle()
        if (!check.error && !check.data) await removeImage(uploaded)
      }
      return error ? failure("No pudimos guardar el producto.", 503)
        : failure("El producto cambió. Actualizá la lista.", 409)
    }
    if (previous && values.image_url !== undefined && values.image_url !== previous) {
      await removeImage(previous)
    }
    return Response.json(data, { status: id ? 200 : 201 })
  } catch {
    return failure("No se pudo completar la operación.", 503)
  }
}
