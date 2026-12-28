"use client"

import Image from "next/image"
import { useEffect, useState } from "react"
import Link from "next/link"
import { ArrowUpRight, CalendarDays, CircleUserRound, MessageCircle, Scissors } from "lucide-react"
import Booking from "@/components/Booking"
import type { Product, Service } from "@/lib/types"

const phone = process.env.NEXT_PUBLIC_WHATSAPP_NUMBER?.replace(/\D/g, "")
const money = new Intl.NumberFormat("es-AR", { style: "currency", currency: "ARS", minimumFractionDigits: 0 })
const categories = { remera: "Remeras", perfume: "Perfumes" } as const

function Contact({ subject }: { subject?: string }) {
  const text = subject ? "Hola, quería consultar por " + subject : "Hola, quería consultar por un turno"
  const label = <><MessageCircle size={19}/>{subject ? "Consultar" : "WhatsApp"}</>
  return phone && /^\d{8,15}$/.test(phone)
    ? <a className="action" href={"https://wa.me/" + phone + "?text=" + encodeURIComponent(text)}>{label}</a>
    : <button className="action" disabled title="WhatsApp pendiente de configuración">{label}</button>
}

function useList<T>(path: string) {
  const [items, setItems] = useState<T[] | null>()
  useEffect(() => {
    const controller = new AbortController()
    fetch(path, { signal: controller.signal }).then(async response => {
      setItems(response.ok ? await response.json() : null)
    }).catch(() => { if (!controller.signal.aborted) setItems(null) })
    return () => controller.abort()
  }, [path])
  return items
}

export default function Home() {
  const [booking, setBooking] = useState(false)
  const [selected, select] = useState<Product["category"]>()
  const products = useList<Product>("/api/products")
  const haircut = useList<Service>("/api/services")?.find(service => service.active)
  const visible = products?.filter(p => p.category === selected)
  const reserve = <button className="action primary" onClick={() => setBooking(true)}><CalendarDays size={19}/>Reservar turno</button>
  return <><main className="home" id="inicio">
    <header><div className="wrap">
      <a href="#inicio"><Image src="/sublime.png" alt="Sublime Studio" unoptimized width={136} height={56}/></a>
      <nav><a href="#inicio">Inicio</a><a href="#tienda">Tienda</a>{haircut && <a href="#servicios">{haircut.name}</a>}</nav>
      {reserve}
    </div></header>
    <section className="hero">
      <Image src="/hero.webp" alt="" fill preload unoptimized/>
      <div className="wrap">
        <div className="eyebrow"><Scissors size={20}/> Barbería masculina</div>
        <h1>Tu estilo.<br/><span>En detalle.</span></h1>
        <div className="actions">{reserve}<Contact/></div>
      </div>
    </section>
    <section className="wrap store" id="tienda">
      <h2>Tienda</h2>
      <div className="categories">
        {(["remera","perfume"] as const).map(key => <button key={key} aria-expanded={selected === key}
          aria-controls="items" onClick={() => select(selected === key ? undefined : key)}>
          <Image src={"/" + key + ".webp"} fill unoptimized alt=""/>
          <span>{categories[key]} <ArrowUpRight/></span>
        </button>)}
      </div>
      <div id="items" aria-live="polite">
        {selected && (visible?.length ? <div className="products">{visible.map(p => <article key={p.id}>
          {p.image_url && <Image unoptimized width={400} height={320} src={p.image_url} alt={p.name}/>}
          <h3>{p.name}</h3><p>{p.description}</p><strong>{money.format(p.price)}</strong>
          <Contact subject={p.name}/>
        </article>)}</div> : <p>{products === undefined ? "Cargando…" : products === null ? "Catálogo temporalmente fuera de servicio." : "Próximamente."}</p>)}
      </div>
    </section>
    {haircut && <section className="wrap services" id="servicios">
      <h2>{haircut.name}</h2>
      <div><strong>Con el barbero que elijas</strong><span>{haircut.duration} min</span>{money.format(haircut.price)}</div>
      {reserve}
    </section>}
    <footer>
      <div className="footer-brand">
        <div className="footer-logo">
          <Image src="/back1.png" width={1672} height={941} unoptimized alt="Sublime Studio"/>
        </div>
        <Link className="session-link" href="/login">
          <CircleUserRound size={19} aria-hidden="true"/>Ingresar
        </Link>
      </div>
    </footer>
  </main>
  {booking && <Booking onClose={() => setBooking(false)}/>}
  </>
}
