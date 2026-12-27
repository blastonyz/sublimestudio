import { writeProduct } from "@/lib/products"

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  return writeProduct(request, (await context.params).id)
}

export const DELETE = PATCH
