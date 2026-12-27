import { collection } from "@/lib/catalog"
import { writeProduct } from "@/lib/products"

export const GET = collection("products")
export const POST = (request: Request) => writeProduct(request)
