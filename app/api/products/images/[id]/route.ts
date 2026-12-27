import { z } from "zod"
import { isAdmin } from "@/auth"
import { db } from "@/lib/db"
import { downloadImage, imagePrefix } from "@/lib/product-images"

export async function GET(_: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params
  const missing = () => new Response(null, { status: 404 })
  if (!z.uuid().safeParse(id).success) return missing()
  try {
    const { data, error } = await db().from("products").select("active")
      .eq("image_url", imagePrefix + id).maybeSingle()
    if (error) return new Response(null, { status: 503 })
    if (!data || (!data.active && !await isAdmin())) return missing()
    const body = await downloadImage(id)
    if (!body) return missing()
    return new Response(body, {
      headers: {
        "Content-Type": "image/webp",
        "Cache-Control": data.active ? "public, max-age=300" : "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    })
  } catch {
    return new Response(null, { status: 502 })
  }
}
