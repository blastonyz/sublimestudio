"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { format, parseISO } from "date-fns";
import { DayPicker } from "react-day-picker";
import { es } from "react-day-picker/locale";
import { ArrowLeft, CircleCheck, X } from "lucide-react";
import type { Barber, Service } from "@/lib/types";
import { validWhatsApp, whatsappHint } from "@/lib/whatsapp";
import s from "./Booking.module.css";

const pesos = new Intl.NumberFormat("es-AR", { style: "currency", currency: "ARS" });

function todayInArgentina() {
  return parseISO(new Intl.DateTimeFormat("sv-SE", {
    timeZone: "America/Argentina/Buenos_Aires",
  }).format(new Date()));
}

async function request(url: string, options: RequestInit) {
  const response = await fetch(url, { cache: "no-store", ...options });
  const data = await response.json().catch(() => null);
  if (response.ok && data) return data;
  if (response.status === 409) throw new Conflict();
  if (response.status === 503 || /configur|supabase|environment/i.test(data?.error)) {
    throw new Error("Las reservas online todavía no están habilitadas. Contactanos para coordinar tu turno.");
  }
  throw new Error(response.status < 500 && data?.error
    ? data.error : "No pudimos completar la solicitud. Volvé a intentar.");
}

class Conflict extends Error {}

function message(error: unknown) {
  return error instanceof Error && !(error instanceof TypeError)
    ? error.message : "No pudimos conectarnos. Revisá tu conexión y volvé a intentar.";
}

function useList<T>(url: string, extract: (value: unknown) => T[]) {
  const [items, setItems] = useState<T[]>();
  const [error, setError] = useState("");
  const [attempt, retry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    request(url, { signal }).then(extract).then((list) => {
      if (!signal.aborted) setItems(list);
    }).catch((err) => {
      if (!signal.aborted) setError(message(err));
    });
    return () => controller.abort();
  }, [url, extract, attempt]);

  const feedback = error ? (
    <div role="alert">
      {error}
      <button className={s.link} type="button" onClick={() => {
        setError("");
        retry(attempt + 1);
      }}>Reintentar</button>
    </div>
  ) : !items && <p role="status">Cargando…</p>;
  return { items, feedback };
}

function activeServices(data: unknown): Service[] {
  if (!Array.isArray(data)) throw new Error("No pudimos cargar los servicios.");
  return data.filter((service) => service.active);
}

function activeBarbers(data: unknown): Barber[] {
  if (!Array.isArray(data)) throw new Error("No pudimos cargar los barberos.");
  return data.filter((barber) => barber.active);
}

function availableTimes(data: unknown): string[] {
  if (!data || typeof data !== "object" || !("slots" in data) || !Array.isArray(data.slots)) {
    throw new Error("No pudimos consultar los horarios.");
  }
  return data.slots;
}

function Times({ url, choose }: { url: string; choose: (time: string) => void }) {
  const { items, feedback } = useList(url, availableTimes);
  return (
    <section>
      <h3>Horarios</h3>
      <p>Hora de Argentina</p>
      {feedback}
      {items?.length === 0 && <p role="status">No quedan turnos para ese día. Elegí otra fecha.</p>}
      <div className={s.times}>
        {items?.map((time) => (
          <button key={time} type="button" onClick={() => choose(time)}>{time}</button>
        ))}
      </div>
    </section>
  );
}

export default function Booking({ onClose }: { onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useId();
  const { items, feedback } = useList("/api/services", activeServices);
  const service = items?.[0];
  const barbers = useList("/api/barbers", activeBarbers);
  const [barberId, setBarberId] = useState("");
  const barber = barbers.items?.find((item) => item.id === barberId);
  const [today] = useState(todayInArgentina);
  const [day, setDay] = useState(today);
  const [time, setTime] = useState("");
  const [contact, setContact] = useState({ name: "", email: "", whatsapp: "" });
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useState<{ id: string; emailSent: boolean }>();
  const date = format(day, "yyyy-MM-dd");
  const url = "/api/availability?date=" + date + "&service_id=" + service?.id + "&barber_id=" + barberId;

  useEffect(() => {
    const modal = dialog.current!;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    modal.showModal();
    return () => {
      modal.close();
      document.body.style.overflow = overflow;
    };
  }, []);

  useEffect(() => {
    dialog.current?.scrollTo(0, 0);
    dialog.current?.querySelector("h2")?.focus();
  }, [time, result]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!service || !barber || saving) return;
    if (!validWhatsApp(contact.whatsapp)) return setError(whatsappHint);
    setSaving(true);
    setError("");
    try {
      const receipt = await request("/api/bookings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          service_id: service.id, barber_id: barber.id, date, time,
          name: contact.name.trim(), email: contact.email.trim(), whatsapp: contact.whatsapp.trim(),
        }),
      });
      setResult(receipt);
    } catch (err) {
      if (err instanceof Conflict) {
        setTime("");
        setError("Ese horario se acaba de ocupar. Elegí otro turno.");
      } else {
        setError(message(err));
      }
    } finally {
      setSaving(false);
    }
  }

  return (
    <dialog ref={dialog} aria-labelledby={title} className={s.modal}
      onCancel={(event) => { event.preventDefault(); onClose(); }}>
      <header>
        <span>Sublime Studio</span>
        <button type="button" aria-label="Cerrar" onClick={onClose}><X size={22} /></button>
      </header>
      <h2 id={title} tabIndex={-1}>
        {result ? "Turno confirmado" : time ? "Tus datos" : "Reservá tu turno"}
      </h2>
      {feedback}
      {items?.length === 0 && <p role="status">Por ahora el corte no está disponible.</p>}
      {service && (!time ? (
        <>
          <div className={s.summary}>
            <strong>{service.name} · {service.duration} min · {pesos.format(service.price)}</strong>
          </div>
          {barbers.feedback}
          {barbers.items?.length === 0 && <p role="status">No hay barberos disponibles.</p>}
          {!!barbers.items?.length && (
            <fieldset className={s.team}>
              <legend>Elegí tu barbero</legend>
              {barbers.items.map(item => (
                <button type="button" key={item.id} aria-pressed={barberId === item.id}
                  onClick={() => { setBarberId(item.id); setError(""); }}>
                  {item.name}
                </button>
              ))}
            </fieldset>
          )}
          {error && <p role="alert">{error}</p>}
          {barber && <div className={s.schedule}>
            <DayPicker mode="single" required locale={es} selected={day} today={today}
              defaultMonth={day} startMonth={today} disabled={{ before: today }}
              onSelect={(value) => { setDay(value); setError(""); }} />
            <Times key={url} url={url} choose={(value) => {
              setError("");
              setTime(value);
            }} />
          </div>}
        </>
      ) : (
        <>
          <div className={s.summary}>
            {result && <CircleCheck aria-hidden size={30} />}
            <strong>{service.name} · {service.duration} min · {pesos.format(service.price)}</strong>
            <span>Barbero: {barber?.name}</span>
            {format(day, "EEEE d 'de' MMMM 'de' yyyy", { locale: es })} · {time} h (Argentina)
          </div>
          {result ? (
            <>
              <p role="status">{result.emailSent
                ? "Te enviamos la confirmación a " + contact.email + "."
                : "Tu turno quedó reservado, pero no pudimos enviar el correo. Guardá estos datos."}</p>
              <p>Código de reserva {result.id}</p>
              <button className={s.primary} type="button" onClick={onClose}>Listo</button>
            </>
          ) : (
            <form onSubmit={submit}>
              <button className={s.link} type="button" disabled={saving}
                onClick={() => { setTime(""); setError(""); }}>
                <ArrowLeft size={16} /> Cambiar turno
              </button>
              {(["name", "email", "whatsapp"] as const).map((field) => (
                <label key={field}>
                  {{ name: "Nombre y apellido", email: "Correo electrónico", whatsapp: "WhatsApp" }[field]}
                  <input required name={field} disabled={saving} value={contact[field]}
                    type={{ name: "text", email: "email", whatsapp: "tel" }[field]}
                    autoComplete={field === "whatsapp" ? "tel" : field}
                    pattern={field === "name" ? ".*\\S.*" : undefined}
                    maxLength={field === "whatsapp" ? 32 : undefined}
                    placeholder={field === "whatsapp" ? "Ej. +54 9 387 123 4567" : undefined}
                    onChange={(event) => setContact({ ...contact, [field]: event.target.value })} />
                </label>
              ))}
              <small>Hasta 3 reservas online cada 7 días por conexión y navegador. Para prevenir abusos registramos la IP y el identificador del navegador.</small>
              {error && <p role="alert">{error}</p>}
              <button className={s.primary} disabled={saving} type="submit">
                {saving ? "Reservando…" : "Confirmar turno"}
              </button>
            </form>
          )}
        </>
      ))}
    </dialog>
  );
}
