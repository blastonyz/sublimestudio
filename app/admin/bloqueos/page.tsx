import Link from "next/link"
import { redirect } from "next/navigation"
import { revalidatePath } from "next/cache"
import { ArrowLeft, LockOpen } from "lucide-react"
import { isAdmin } from "@/auth"
import { db } from "@/lib/db"
import { uuid } from "@/lib/booking"
import s from "../admin.module.css"

const path = "/admin/bloqueos"
const clock = new Intl.DateTimeFormat("es-AR", {
  timeZone: "America/Argentina/Buenos_Aires", dateStyle: "short", timeStyle: "short",
})

type Origin = {
  booking_id: string
  ip: string
  user_agent: string
  reserved_at: string
  blocked_at: string | null
  expires_at: string
  name: string | null
  date: string | null
  time: string | null
}

async function release(form: FormData) {
  "use server"
  if (!(await isAdmin())) redirect("/login")
  const id = uuid.safeParse(form.get("booking_id"))
  if (!id.success) redirect(path + "?error=1")
  const { error } = await db().from("booking_limits").delete().eq("booking_id", id.data)
  if (error) redirect(path + "?error=1")
  revalidatePath(path)
  redirect(path)
}

export default async function Limits({ searchParams }: { searchParams: Promise<{error?: string}> }) {
  if (!(await isAdmin())) redirect("/login")
  const { data, error } = await db().rpc("list_booking_limits")
  const rows: Origin[] = data ?? []
  return <main className={s.panel}>
    <Link href="/admin"><ArrowLeft size={16}/> Volver al panel</Link>
    <header className={s.head}><h1>Bloqueos y reservas web</h1></header>
    <p>Una reserva cada 7 días por IP y navegador. El segundo intento se bloquea hasta el vencimiento original. Dos personas pueden compartir ambos datos.</p>
    <p>Al liberar el cupo se elimina este registro y se permite otra reserva. El turno existente se conserva.</p>
    {(await searchParams).error && <p role="alert">No se pudo liberar el cupo.</p>}
    {error ? <p role="alert">No se pudieron cargar los registros.</p> :
      !rows.length ? <p>No hay reservas web con un límite vigente.</p> :
      <div className={s.list}>
        {rows.map(row => <article key={row.booking_id}>
          <span>
            <strong>{row.name || "Turno eliminado"}</strong>
            {row.date && <div>{row.date.split("-").reverse().join("/")} · {row.time}</div>}
            <small>Reserva web del {clock.format(new Date(row.reserved_at))}</small>
          </span>
          <span>
            <strong>IP {row.ip}</strong>
            <details><summary>User-Agent</summary><small>{row.user_agent}</small></details>
          </span>
          <span>
            <strong>{row.blocked_at ? "Intento bloqueado" : "Cupo usado"}</strong>
            {row.blocked_at && <div>{clock.format(new Date(row.blocked_at))}</div>}
            <small>Vence el {clock.format(new Date(row.expires_at))}</small>
            <form action={release}>
              <input type="hidden" name="booking_id" value={row.booking_id}/>
              <button type="submit"><LockOpen size={16}/>Liberar cupo</button>
            </form>
          </span>
        </article>)}
      </div>}
  </main>
}
