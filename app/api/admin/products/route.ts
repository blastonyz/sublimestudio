import { collection, mutation } from "@/lib/catalog"

export const GET = collection("products")
export const POST = (request: Request) => mutation("products")(request)
