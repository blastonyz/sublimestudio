import { collection, mutation } from "@/lib/catalog"

export const GET = collection("services")
export const POST = (request: Request) => mutation("services")(request)
