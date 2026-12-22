import { collection, mutation } from "@/lib/catalog"

export const GET = collection("days")
export const POST = (request: Request) => mutation("days")(request)
