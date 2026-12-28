"use client";

import { useEffect, useState } from "react";
import FullCalendar from "@fullcalendar/react";
import dayGrid from "@fullcalendar/daygrid";
import es from "@fullcalendar/core/locales/es";
import { RefreshCw } from "lucide-react";
import type { Booking } from "@/lib/types";
import styles from "./agenda.module.css";

type Appointment = Pick<Booking, "id" | "name" | "date" | "time" | "duration" | "status">;

const clock = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "America/Argentina/Buenos_Aires",
  dateStyle: "short",
  timeStyle: "medium",
});

// Representamos el reloj argentino en UTC para evitar conversiones del navegador.
function now() {
  return clock.format(new Date()).replace(" ", "T") + "Z";
}

function toEvent(row: Appointment) {
  const time = row.time.slice(0, 5);
  const start = new Date(`${row.date}T${time}:00Z`);
  return {
    id: row.id,
    title: row.name,
    start,
    end: new Date(start.getTime() + row.duration * 60000),
    classNames: row.status === "cancelled" ? [styles.cancelled] : [],
    extendedProps: { time, duration: row.duration, status: row.status },
  };
}

export default function Agenda() {
  const [events, setEvents] = useState<ReturnType<typeof toEvent>[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);

  function refresh() {
    setLoading(true);
    setError("");
    setRevision(value => value + 1);
  }

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    async function load() {
      try {
        const response = await fetch("/api/barber/bookings", { cache: "no-store", signal });
        if (signal.aborted) return;
        if (response.status === 403 || response.status === 401) {
          setEvents(null);
          setError("Ya no tenés acceso a esta agenda.");
          return;
        }
        if (!response.ok) throw new Error();
        const rows: Appointment[] = await response.json();
        if (!signal.aborted) setEvents(rows.map(toEvent));
      } catch {
        if (!signal.aborted) {
          setEvents(null);
          setError("No pudimos cargar la agenda. Volvé a intentar con Actualizar.");
        }
      } finally {
        if (!signal.aborted) setLoading(false);
      }
    }
    void load();
    window.addEventListener("focus", refresh);
    window.addEventListener("agenda:refresh", refresh);
    return () => {
      controller.abort();
      window.removeEventListener("focus", refresh);
      window.removeEventListener("agenda:refresh", refresh);
    };
  }, [revision]);

  return (
    <section aria-label="Mis turnos" aria-busy={loading}>
      <div className={styles.row}>
        <div>
          <h1>Mi agenda</h1>
          <small>Hora de Argentina</small>
        </div>
        <button className={styles.button} onClick={refresh} disabled={loading}>
          <RefreshCw size={16} aria-hidden /> Actualizar
        </button>
      </div>
      {loading && !events && <p role="status">Cargando turnos…</p>}
      {error && <p role="alert">{error}</p>}
      {events && (
        <div className={styles.calendar} data-testid="barber-calendar">
          {!events.length && <p role="status">No tenés turnos asignados.</p>}
          <FullCalendar
            plugins={[dayGrid]}
            locale={es}
            timeZone="UTC"
            now={now}
            initialView={window.matchMedia("(max-width: 760px)").matches ? "dayGridDay" : "dayGridWeek"}
            headerToolbar={{ left: "prev,next today", center: "title", right: "dayGridDay,dayGridWeek" }}
            buttonText={{ today: "Hoy", day: "Día", week: "Semana" }}
            height="auto"
            editable={false}
            selectable={false}
            eventDisplay="block"
            eventOrder="start,title"
            events={events}
            eventContent={({ event }) => {
              const { time, duration, status } = event.extendedProps;
              return (
                <div className={styles.booking} data-testid="barber-booking" data-status={status}>
                  <span>{time} · {duration} min</span>
                  <strong>{event.title}</strong>
                  <span>{status === "cancelled" ? "Cancelado" : "Confirmado"}</span>
                </div>
              );
            }}
          />
        </div>
      )}
    </section>
  );
}
