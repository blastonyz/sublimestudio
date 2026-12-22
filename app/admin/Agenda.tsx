import FullCalendar from "@fullcalendar/react";
import dayGrid from "@fullcalendar/daygrid";
import timeGrid from "@fullcalendar/timegrid";
import es from "@fullcalendar/core/locales/es";
import type { Booking, Service } from "@/lib/types";
import type { Draft } from "./page";
import s from "./admin.module.css";

const clock = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "America/Argentina/Buenos_Aires",
  dateStyle: "short",
  timeStyle: "medium",
});

// Treat wall times as UTC throughout the grid so the browser never shifts them.
function now() {
  return clock.format(new Date()).replace(" ", "T") + "Z";
}

type Props = { bookings: Booking[]; services: Service[]; edit: (draft: Draft) => void };

export default function Agenda({ bookings, services, edit }: Props) {
  const events = bookings.map(row => {
    const start = new Date(`${row.date}T${row.time.slice(0, 5)}:00Z`);
    const cancelled = row.status === "cancelled";
    const service = services.find(item => item.id === row.service_id);
    return {
      id: row.id,
      title: `${cancelled ? "Cancelado · " : ""}${row.name} · ${service?.name ?? "Servicio eliminado"}`,
      start,
      end: new Date(start.getTime() + row.duration * 60000),
      classNames: cancelled ? [s.cancelled] : [],
    };
  });

  return <div className={s.agenda}>
    <FullCalendar
      locale={es}
      plugins={[dayGrid, timeGrid]}
      timeZone="UTC"
      now={now}
      nowIndicator
      initialView={window.matchMedia("(max-width: 680px)").matches ? "timeGridDay" : "timeGridWeek"}
      headerToolbar={{ left: "prev,next today", center: "title", right: "dayGridMonth,timeGridWeek,timeGridDay" }}
      buttonText={{ today: "Hoy", month: "Mes", week: "Semana", day: "Día" }}
      height={620}
      scrollTime="09:00:00"
      allDaySlot={false}
      eventTimeFormat={{ hour: "2-digit", minute: "2-digit", hour12: false }}
      dayMaxEvents={3}
      events={events}
      eventInteractive
      eventClick={({ event }) => {
        const row = bookings.find(item => item.id === event.id);
        if (row) edit({ row });
      }}
    />
  </div>;
}
