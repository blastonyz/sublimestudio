import { randomUUID } from "node:crypto"
import { v2 as cloudinary } from "cloudinary"
import sharp from "sharp"

export const imagePrefix = "/api/products/images/"
const folder = "sublime/products/"
const formats = new Map([["image/jpeg", "jpeg"], ["image/png", "png"], ["image/webp", "webp"]])

export function configured() {
  const config = cloudinary.config()
  return Boolean(config.cloud_name && config.api_key && config.api_secret)
}

export async function prepareImage(file: File) {
  if (!file.size || file.size > 4 * 1024 * 1024 || !formats.has(file.type)) return null
  try {
    const image = sharp(Buffer.from(await file.arrayBuffer()), { limitInputPixels: 40000000, failOn: "error" })
    const meta = await image.metadata()
    if (meta.format !== formats.get(file.type) || (meta.pages ?? 1) > 1) return null
    const bytes = await image.rotate().resize(1600, 1600, { fit: "inside", withoutEnlargement: true })
      .webp({ quality: 85 }).toBuffer()
    return bytes.length <= 4 * 1024 * 1024 ? bytes : null
  } catch {
    return null
  }
}

export async function uploadImage(bytes: Buffer) {
  const id = randomUUID()
  const publicId = folder + id
  await new Promise<void>((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream({
      resource_type: "image", type: "authenticated", public_id: publicId,
      overwrite: false, timeout: 25000,
    }, (error, asset) => {
      if (error || asset?.public_id !== publicId) reject(new Error("Falló la carga de imagen"))
      else resolve()
    })
    stream.on("error", reject)
    stream.end(bytes)
  })
  return imagePrefix + id
}

export async function removeImage(path: string) {
  if (!path.startsWith(imagePrefix)) return
  const id = path.slice(imagePrefix.length)
  if (!/^[a-f0-9-]{36}$/.test(id)) return
  try {
    const result = await cloudinary.uploader.destroy(folder + id, { type: "authenticated", invalidate: true })
    if (!["ok", "not found"].includes(result.result)) throw new Error()
  } catch {
    console.warn("Quedó pendiente retirar la imagen de producto", id)
  }
}

export async function downloadImage(id: string) {
  const url = cloudinary.url(folder + id, {
    resource_type: "image", type: "authenticated", sign_url: true, secure: true, format: "webp",
  })
  const response = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(12000) })
  if (!response.ok || response.headers.get("content-type")?.split(";")[0] !== "image/webp") return null
  return response.body
}
