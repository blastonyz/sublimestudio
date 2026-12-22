import { isAdmin } from "@/auth"

export function failure(error: string, status: number) {
  return Response.json({ error }, { status })
}

export async function adminGuard(): Promise<Response | null> {
  try {
    return await isAdmin() ? null : failure("Acceso restringido", 403)
  } catch {
    return failure("No se pudo verificar el acceso", 503)
  }
}
