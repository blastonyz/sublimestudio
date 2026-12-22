"use client";

import { useEffect, useState } from "react";
import { CalendarDays, Clock3, Plus, RefreshCw, Scissors, ShoppingBag, Pencil } from "lucide-react";
import type { Booking, Day, Product, Service } from "@/lib/types";
import Agenda from "./Agenda";
import Editor from "./Editor";
import s from "./admin.module.css";

const sections = {
  bookings: ["Turnos", "turno", CalendarDays],
  products: ["Productos", "producto", ShoppingBag],
  services: ["Servicios", "servicio", Scissors],
  days: ["Horarios", "horario", Clock3],
} as const;
export type Section = keyof typeof sections;
export type Row = Booking | Product | Service | Day;
export type Draft = { row?: Row };

const pesos = new Intl.NumberFormat("es-AR", { style: "currency", currency: "ARS" });
const dateLabel = (date: string) => date.split("-").reverse().join("/");

async function list(section: Section, signal: AbortSignal): Promise<Row[]> {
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
  const [rows, setRows] = useState<Row[]>([]);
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
    ]).then(([items, options]) => {
      if (signal.aborted) return;
      setRows(items);
      setServices(options as Service[]);
    }).catch(reason => {
      if (!signal.aborted) setError(reason instanceof TypeError ? "Revisá tu conexión e intentá de nuevo." : reason.message);
    }).finally(() => {
      if (!signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, [section, version]);

  const isAgenda = section === "bookings";
  const ready = !loading && !error;
  const canCreate = ready && (!isAgenda || services.some(item => item.active));
  const ordered = [...rows].sort((a, b) => {
    const key = (r: Row) => "date" in r ? r.date + ("time" in r ? r.time : "") : r.name;
    return key(a).localeCompare(key(b), "es");
  });

  return (
    <section>
      <div className={s.head}>
        <h1>{title}</h1>
        <button aria-label="Actualizar" disabled={loading} onClick={() => reload()}><RefreshCw size={17}/></button>
        <button className={s.gold} disabled={!canCreate} onClick={() => edit({})}>
          <Plus size={18}/>Nuevo {singular}
        </button>
      </div>
      {notice && <p role="status">{notice}</p>}
      {loading && <p role="status">Actualizando…</p>}
      {error && <div role="alert">{error} <button onClick={() => reload()}>Reintentar</button></div>}
      {section === "days" && <p>De martes a sábado, de 10 a 20 h, cada 30 minutos. Agregá una fecha para cambiar el horario o cerrar ese día.</p>}
      {isAgenda && <>
        <div className={s.switcher}>
          <button aria-pressed={calendar} onClick={() => showCalendar(true)}>Calendario</button>
          <button aria-pressed={!calendar} onClick={() => showCalendar(false)}>Lista</button>
          <small>Hora de Argentina</small>
        </div>
        {ready && !canCreate && <p>Activá un servicio para poder crear turnos.</p>}
      </>}
      <div hidden={!ready && !rows.length} inert={!ready}>
        {isAgenda && calendar ? (
          (ready || rows.length > 0) && <Agenda bookings={rows as Booking[]} services={services} edit={edit} />
        ) : (
          <div className={s.list}>
            {!rows.length && <p>{section === "days" ? "Sin excepciones." : "Todavía no hay registros."}</p>}
            {ordered.map(row => (
              <button key={row.id} onClick={() => edit({ row })}>
                <span>
                  <strong>{"name" in row ? row.name : dateLabel(row.date)}</strong>
                  <small>{"service_id" in row
                    ? `${dateLabel(row.date)} · ${row.time.slice(0,5)} · ${services.find(item => item.id === row.service_id)?.name ?? "Servicio eliminado"} · ${row.duration} min`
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
      {draft && <Editor section={section} singular={singular} draft={draft} services={services}
        close={() => edit(null)} saved={message => { edit(null); reload(message); }} />}
    </section>
  );
}

