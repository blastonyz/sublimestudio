import { collection, mutation } from "@/lib/catalog"

export const GET = collection("barbers")
export const POST = (request: Request) => mutation("barbers")(request)
