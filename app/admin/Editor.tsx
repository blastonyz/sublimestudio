import { useEffect, useRef, useState, type FormEvent } from "react";
import { Trash2, X } from "lucide-react";
import type { Service } from "@/lib/types";
import type { Draft, Section } from "./page";
import s from "./admin.module.css";

type Props = {
  section: Section;
  singular: string;
  draft: Draft;
  services: Service[];
  close: () => void;
  saved: (message: string) => void;
};

function validImage(path: string) {
  if (/[\\\r\n\t]/.test(path)) return false;
  if (path.startsWith("/")) return /^\/[\w.-][\w./-]*$/.test(path);
  return /^https:\/\//i.test(path) && URL.canParse(path);
}

export default function Editor({ section, singular, draft, services, close, saved }: Props) {
  const { row } = draft;
  const product = row && "category" in row ? row : undefined;
  const booking = row && "service_id" in row ? row : undefined;
  const day = row && "closed" in row ? row : undefined;
  const dialog = useRef<HTMLDialogElement>(null);
  const [closed, setClosed] = useState(day?.closed ?? false);
  const [removing, setRemoving] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [duration, setDuration] = useState(String(booking?.duration ?? services.find(item => item.active)?.duration ?? 30));

  useEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => element.close();
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const fields = new FormData(event.currentTarget);
    const get = (key: string) => String(fields.get(key) ?? "").trim();
    const name = get("name");
    const price = Number(get("price"));
    const active = fields.has("active");
    const date = get("date");
    const image_url = get("image_url");
    const opens = get("opens") || "10:00";
    const closes = get("closes") || "20:00";
    if (!removing) {
      if (section !== "days" && !name) return setError("Ingresá un nombre.");
      if (section === "products" && image_url && !validImage(image_url)) return setError("Usá una URL https:// o una ruta local que empiece con /.");
      if (section === "days" && !closed && opens >= closes) return setError("El cierre debe ser posterior a la apertura.");
    }

    const body = {
      products: { name, category: get("category"), description: get("description"), price, image_url, active },
      services: { name, price, duration: Number(get("duration")), active },
      days: { date, opens, closes, closed },
      bookings: {
        name, date, time: get("time"), email: get("email"), whatsapp: get("whatsapp"),
        service_id: get("service_id"), status: get("status"), duration: Number(duration),
      },
    }[section];

    setBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/admin/${section}${row ? "/" + row.id : ""}`, {
        method: removing ? "DELETE" : row ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: removing ? undefined : JSON.stringify(body),
      });
      if (!response.ok || response.redirected) {
        const data = await response.json().catch(() => null);
        const conflict = response.status === 409 && section === "bookings";
        setError(data?.error || (conflict ? "Ese horario ya está ocupado." : "No se pudo completar la operación. Volvé a intentarlo."));
        setBusy(false);
        return;
      }
      saved(removing ? "Registro eliminado." : "Cambios guardados.");
    } catch {
      setError("Se perdió la conexión. Actualizá la lista antes de volver a intentarlo.");
      setBusy(false);
    }
  }

  return (
    <dialog ref={dialog} className={s.dialog} aria-labelledby="editor-title"
      onCancel={event => { event.preventDefault(); if (!busy) close(); }}>
      <div className={s.head}>
        <h2 id="editor-title">{removing ? "Eliminar" : row ? "Editar" : "Nuevo"} {singular}</h2>
        <button aria-label="Cerrar" disabled={busy} onClick={close}><X size={18}/></button>
      </div>
      <form onSubmit={submit}>
        <fieldset disabled={busy || removing} hidden={removing}>
          {section !== "days" && <label>Nombre
            <input name="name" maxLength={100} required defaultValue={row && "name" in row ? row.name : ""}/>
          </label>}
          {section === "products" && <>
            <label>Categoría
              <select name="category" defaultValue={product?.category}>
                <option value="remera">Remera</option><option value="perfume">Perfume</option>
              </select>
            </label>
            <label>Descripción<textarea name="description" maxLength={2000} rows={3} defaultValue={product?.description}/></label>
            <label>Imagen (HTTPS o ruta local)
              <input name="image_url" placeholder="/productos/remera.webp" defaultValue={product?.image_url}/>
            </label>
          </>}
          {section === "services" && <label>Duración (minutos)
            <input type="number" name="duration" min={1} max={600} required defaultValue={row && "duration" in row ? row.duration : 30}/>
          </label>}
          {(section === "services" || section === "products") && <>
            <label>Precio (ARS)
              <input type="number" min={0} max={9999999999.99} step="0.01" name="price" required defaultValue={row && "price" in row ? row.price : ""}/>
            </label>
            <label className={s.check}><input type="checkbox" name="active" defaultChecked={row && "active" in row ? row.active : true}/>Activo</label>
          </>}
          {(section === "days" || section === "bookings") && <label>Fecha
            <input type="date" name="date" required defaultValue={day?.date ?? booking?.date}/>
          </label>}
          {section === "days" && <>
            <label className={s.check}><input type="checkbox" checked={closed} onChange={e => setClosed(e.target.checked)}/>Cerrado todo el día</label>
            <div className={s.pair} hidden={closed}>
              <label>Apertura<input type="time" name="opens" required={!closed} defaultValue={day?.opens.slice(0,5) ?? "10:00"}/></label>
              <label>Cierre<input type="time" name="closes" required={!closed} defaultValue={day?.closes.slice(0,5) ?? "20:00"}/></label>
            </div>
          </>}
          {section === "bookings" && <>
            <label>Servicio
              <select name="service_id" required defaultValue={booking?.service_id}
                onChange={e => setDuration(String(e.target.value === booking?.service_id ? booking.duration : services.find(item => item.id === e.target.value)?.duration ?? 30))}>
                {booking && !services.some(item => item.id === booking.service_id) && <option value={booking.service_id}>Servicio eliminado</option>}
                {services.filter(item => item.active || item.id === booking?.service_id).map(item =>
                  <option key={item.id} value={item.id}>{item.name}{!item.active && " (inactivo)"}</option>)}
              </select>
            </label>
            <div className={s.pair}>
              <label>Hora (Argentina)<input type="time" name="time" required defaultValue={booking?.time.slice(0,5)}/></label>
              <label>Duración (min)<input type="number" readOnly value={duration}/></label>
            </div>
            <label>Correo electrónico<input type="email" name="email" required defaultValue={booking?.email}/></label>
            <label>WhatsApp<input type="tel" name="whatsapp" required defaultValue={booking?.whatsapp}/></label>
            <label>Estado<select name="status" defaultValue={booking?.status}>
              <option value="confirmed">Confirmado</option><option value="cancelled">Cancelado</option>
            </select></label>
          </>}
        </fieldset>
        {removing && row && <p>¿Eliminar «{"name" in row ? row.name : row.date}»{"time" in row && ` del ${row.date} a las ${row.time.slice(0,5)}`}? Esta acción es permanente.</p>}
        {error && <p role="alert">{error}</p>}
        <div className={s.actions}>
          {row && !removing && <button type="button" className={s.danger} disabled={busy}
            onClick={() => { setError(""); setRemoving(true); }}><Trash2 size={16}/>Eliminar</button>}
          <button type="button" disabled={busy} onClick={() => {
            if (!removing) return close();
            setError("");
            setRemoving(false);
          }}>{removing ? "Volver" : "Cancelar"}</button>
          <button type="submit" className={removing ? s.danger : s.gold} disabled={busy}>
            {busy ? "Procesando…" : removing ? "Sí, eliminar" : "Guardar"}
          </button>
        </div>
      </form>
    </dialog>
  );
}

