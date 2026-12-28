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

type BanRecord = Pick<Origin, "ip" | "user_agent"> & {id:string; created_at:string}

async function changeLimit(form: FormData) {
  "use server"
  if (!(await isAdmin())) redirect("/login")
  const id = uuid.safeParse(form.get("id"))
  const op = form.get("operation")
  if (!id.success || !["release","block","unblock"].includes(String(op))) redirect(path + "?error=1")
  const client = db()
  const { error } = op === "block"
    ? await client.rpc("ban_booking_origin", { p_booking: id.data })
    : op === "unblock"
      ? await client.from("booking_bans").delete().eq("id", id.data)
      : await client.from("booking_limits").delete().eq("booking_id", id.data)
  if (error) redirect(path + "?error=1")
  revalidatePath(path)
  redirect(path)
}

export default async function Limits({ searchParams }: { searchParams: Promise<{error?: string}> }) {
  if (!(await isAdmin())) redirect("/login")
  const client = db()
  const [limits, permanent] = await Promise.all([
    client.rpc("list_booking_limits"),
    client.from("booking_bans").select("id,ip,user_agent,created_at").order("created_at", {ascending:false}),
  ])
  const error = limits.error || permanent.error
  const rows: Origin[] = limits.data ?? []
  const bans: BanRecord[] = permanent.data ?? []
  const blocked = (row: Origin) => bans.some(ban =>
    ban.ip.split("/")[0] === row.ip && ban.user_agent === row.user_agent)
  return <main className={s.panel}>
    <Link href="/admin"><ArrowLeft size={16}/> Volver al panel</Link>
    <header className={s.head}><h1>Bloqueos y reservas web</h1></header>
    {(await searchParams).error && <p role="alert">No se pudo realizar el cambio. Actualizá la lista.</p>}
    <h2>Bloqueos permanentes</h2>
    <p>Solo se bloquean reservas web si coinciden la IP y el User-Agent. El bloqueo permanece hasta que lo levantes, incluso si eliminás el turno.</p>
    {!error && !bans.length && <p>No hay bloqueos permanentes.</p>}
    <div className={s.list}>
      {bans.map(ban => <article key={ban.id}>
        <span><strong>IP {ban.ip.split("/")[0]}</strong><small>Desde el {clock.format(new Date(ban.created_at))}</small></span>
        <details><summary>User-Agent</summary><small>{ban.user_agent}</small></details>
        <form action={changeLimit}>
          <input type="hidden" name="id" value={ban.id}/>
          <button name="operation" value="unblock"><LockOpen size={16}/>Levantar bloqueo</button>
        </form>
      </article>)}
    </div>
    <h2>Reservas de los últimos 7 días</h2>
    <p>Hasta 3 reservas por IP y navegador. Liberar un cupo conserva el turno y los bloqueos permanentes. Levantar un bloqueo conserva el límite semanal.</p>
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
            <form action={changeLimit}>
              <input type="hidden" name="id" value={row.booking_id}/>
              <button name="operation" value="release"><LockOpen size={16}/>Liberar cupo</button>
            </form>
            {blocked(row) ? <strong>Bloqueo permanente activo</strong> :
              <details>
                <summary>Bloquear permanentemente</summary>
                <p>Otras personas pueden compartir esta IP y navegador. ¿Confirmás el bloqueo?</p>
                <form action={changeLimit}>
                  <input type="hidden" name="id" value={row.booking_id}/>
                  <button className={s.danger} name="operation" value="block">Confirmar bloqueo</button>
                </form>
              </details>}
          </span>
        </article>)}
      </div>}
  </main>
}
