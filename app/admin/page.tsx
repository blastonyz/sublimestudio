"use client";

import { useEffect, useState } from "react";
import { CalendarDays, Clock3, Plus, RefreshCw, Scissors, ShoppingBag, Pencil, Users, Contact } from "lucide-react";
import type { Barber, Booking, Client, Day, Product, Service } from "@/lib/types";
import Agenda from "./Agenda";
import Editor from "./Editor";
import ShopHours from "./ShopHours";
import s from "./admin.module.css";

const sections = {
  bookings: ["Turnos", "turno", CalendarDays],
  barbers: ["Barberos", "barbero", Users],
  clients: ["Clientes", "cliente", Contact],
  products: ["Productos", "producto", ShoppingBag],
  services: ["Servicios", "servicio", Scissors],
  days: ["Horarios", "horario", Clock3],
} as const;
export type Section = keyof typeof sections;
export type Row = Booking | Product | Service | Day | Barber;
type Item = Row | Client;
export type Draft = { row?: Row };

const pesos = new Intl.NumberFormat("es-AR", { style: "currency", currency: "ARS" });
const dateLabel = (date: string) => date.split("-").reverse().join("/");

async function list(section: Section, signal: AbortSignal): Promise<Item[]> {
  const response = await fetch(`/api/admin/${section}`, { signal, cache: "no-store" });
  const data = await response.json().catch(() => null);
  if (!response.ok || !Array.isArray(data)) {
    throw new Error(data?.error || `No se pudieron cargar los datos de ${sections[section][0].toLowerCase()}.`);
  }
  return data;
}

export default function AdminPage() {
  const [section, select] = useState<Section>("bookings");
  return (
    <div className={s.panel}>
      <nav aria-label="Administración">
        {(Object.keys(sections) as Section[]).map(key => {
          const [label, , Icon] = sections[key];
          return <button key={key} aria-pressed={section === key} onClick={() => select(key)}>
            <Icon size={18} />{label}
          </button>;
        })}
      </nav>
      <Workspace section={section} key={section} />
    </div>
  );
}

function Workspace({ section }: { section: Section }) {
  const [title, singular] = sections[section];
  const [version, refresh] = useState(0);
  const [loading, setLoading] = useState(true);
  const [rows, setRows] = useState<Item[]>([]);
  const [barbers, setBarbers] = useState<Barber[]>([]);
  const [filter, setFilter] = useState("");
  const [search, setSearch] = useState("");
  const [services, setServices] = useState<Service[]>([]);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [draft, edit] = useState<Draft | null>(null);
  const [calendar, showCalendar] = useState(true);

  function reload(message = "") {
    setNotice(message);
    setLoading(true);
    setError("");
    refresh(n => n + 1);
  }

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    Promise.all([
      list(section, signal),
      section === "bookings" ? list("services", signal) : [],
      section === "bookings" ? list("barbers", signal) : [],
    ]).then(([items, options, team]) => {
      if (signal.aborted) return;
      setBarbers(team as Barber[]);
      setFilter(id => id === "unassigned" || team.some(item => item.id === id) ? id : "");
      setRows(items);
      setServices(options as Service[]);
    }).catch(reason => {
      if (!signal.aborted) setError(reason instanceof TypeError ? "Revisá tu conexión e intentá de nuevo." : reason.message);
    }).finally(() => {
      if (!signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, [section, version]);

  useEffect(() => {
    if (section !== "bookings" && section !== "clients") return;
    const sync = () => refresh(version => version + 1);
    window.addEventListener("agenda:refresh", sync);
    window.addEventListener("focus", sync);
    return () => {
      window.removeEventListener("agenda:refresh", sync);
      window.removeEventListener("focus", sync);
    };
  }, [section]);

  const isAgenda = section === "bookings";
  const ready = !loading && !error;
  const canCreate = ready && (!isAgenda || (services.some(item => item.active) && barbers.some(item => item.active)));
  const visible = rows.filter(item => {
    if ("barber_id" in item) return !filter || (item.barber_id ?? "unassigned") === filter;
    if ("email" in item) return matchesClient(item, search);
    return true;
  });
  const ordered = [...visible].sort((a, b) => {
    if ("is_primary" in a && "is_primary" in b) return Number(b.is_primary) - Number(a.is_primary);
    const key = (r: Item) => "date" in r ? r.date + ("time" in r ? r.time : "") : r.name;
    return key(a).localeCompare(key(b), "es");
  });

  return (
    <section>
      <div className={s.head}>
        <h1>{title}</h1>
        <button aria-label="Actualizar" disabled={loading} onClick={() => reload()}><RefreshCw size={17}/></button>
        {section !== "clients" && section !== "services" && <button className={s.gold} disabled={!canCreate} onClick={() => edit({})}>
          <Plus size={18}/>{section === "days" ? "Nueva excepción" : "Nuevo " + singular}
        </button>}
      </div>
      {notice && <p role="status">{notice}</p>}
      {loading && <p role="status">Actualizando…</p>}
      {error && <div role="alert">{error} <button onClick={() => reload()}>Reintentar</button></div>}
      {section === "days" && <>
        <ShopHours />
        <h2>Excepciones por fecha</h2>
        <p>Estas fechas reemplazan el horario semanal para todo el local.</p>
      </>}
      {section === "clients" && <div className={s.switcher}>
        <input type="search" aria-label="Buscar clientes" placeholder="Nombre, correo o WhatsApp"
          value={search} onChange={e => setSearch(e.target.value)}/>
      </div>}
      {isAgenda && <>
        <div className={s.switcher}>
          <button aria-pressed={calendar} onClick={() => showCalendar(true)}>Calendario</button>
          <button aria-pressed={!calendar} onClick={() => showCalendar(false)}>Lista</button>
          <select aria-label="Filtrar por barbero" value={filter} onChange={e => setFilter(e.target.value)}>
            <option value="">Todos los barberos</option>
            <option value="unassigned">Sin barbero</option>
            {barbers.map(item => <option key={item.id} value={item.id}>{item.name}{!item.active && " (inactivo)"}</option>)}
          </select>
          <small>Hora de Argentina</small>
        </div>
        {ready && !canCreate && <p>Para crear turnos se necesitan el servicio Corte y un barbero activo.</p>}
      </>}
      <div hidden={!ready && !rows.length} inert={!ready}>
        {isAgenda && calendar ? (
          (ready || rows.length > 0) && <Agenda bookings={visible as Booking[]} barbers={barbers} services={services} edit={edit} />
        ) : (
          <div className={s.list}>
            {!ordered.length && <p>{rows.length ? "Sin resultados." : section === "days" ? "Sin excepciones." : "Todavía no hay registros."}</p>}
            {ordered.map(row => "email" in row && !("service_id" in row) ? (
              <article key={row.id}>
                <strong>{row.name}</strong>
                <small>{row.email}</small>
                <small>{row.whatsapp}</small>
              </article>
            ) : (
              <button key={row.id} onClick={() => edit({ row })}>
                <span>
                  <strong>{"name" in row ? row.name : dateLabel(row.date)}</strong>
                  <small>{"service_id" in row
                    ? `${dateLabel(row.date)} · ${row.time.slice(0,5)} · ${barbers.find(item => item.id === row.barber_id)?.name ?? "Sin barbero"} · ${services.find(item => item.id === row.service_id)?.name ?? "Servicio anterior"} · ${row.duration} min`
                    : "is_primary" in row ? row.is_primary ? "Principal" : "Barbero"
                    : "price" in row
                      ? `${"category" in row ? row.category : row.duration + " min"} · ${pesos.format(row.price)}`
                      : row.closed ? "Sin atención" : `${row.opens.slice(0,5)} a ${row.closes.slice(0,5)} h`}</small>
                </span>
                <small>{"status" in row ? row.status === "confirmed" ? "Confirmado" : "Cancelado"
                  : "active" in row ? row.active ? "Activo" : "Inactivo" : row.closed ? "Cerrado" : "Abierto"}</small>
                <Pencil size={16}/>
              </button>
            ))}
          </div>
        )}
      </div>
      {draft && section !== "clients" && <Editor section={section} singular={singular} draft={draft} services={services}
        barbers={barbers} selectedBarber={filter}
        close={() => edit(null)} saved={message => { edit(null); reload(message); }} />}
    </section>
  );
}

function matchesClient(client: Client, search: string) {
  const normalize = (value: string) => value.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");
  const query = normalize(search.trim());
  const digits = query.replace(/\D/g, "");
  return normalize(`${client.name} ${client.email} ${client.whatsapp}`).includes(query)
    || (!!digits && /^[+()\d\s.-]+$/.test(query) && client.whatsapp.replace(/\D/g, "").includes(digits));
}

