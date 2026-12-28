import { useEffect, useRef, useState, type FormEvent } from "react";
import { Trash2, X } from "lucide-react";
import Image from "next/image";
import type { Barber, Service } from "@/lib/types";
import type { Draft, Section } from "./page";
import s from "./admin.module.css";

type Props = {
  section: Exclude<Section, "clients">;
  barbers: Barber[];
  selectedBarber: string;
  singular: string;
  draft: Draft;
  services: Service[];
  close: () => void;
  saved: (message: string) => void;
};

const photoTypes = ["image/jpeg", "image/png", "image/webp"];
type PhotoChange = "keep" | "remove" | { file: File; preview: string };

export default function Editor({ section, singular, draft, services, barbers, selectedBarber, close, saved }: Props) {
  const { row } = draft;
  const product = row && "category" in row ? row : undefined;
  const booking = row && "service_id" in row ? row : undefined;
  const day = row && "closed" in row ? row : undefined;
  const dialog = useRef<HTMLDialogElement>(null);
  const [closed, setClosed] = useState(day?.closed ?? false);
  const [removing, setRemoving] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const photoInput = useRef<HTMLInputElement>(null);
  const [photo, setPhoto] = useState<PhotoChange>("keep");
  const [photoError, setPhotoError] = useState("");
  const preview = photo === "keep" ? product?.image_url : photo === "remove" ? "" : photo.preview;

  useEffect(() => {
    if (typeof photo === "object") return () => URL.revokeObjectURL(photo.preview);
  }, [photo]);

  function changePhoto(action: "keep" | "remove" | File) {
    setPhotoError("");
    if (typeof action === "string") {
      photoInput.current!.value = "";
      setPhoto(action);
    } else if (!photoTypes.includes(action.type) || !action.size || action.size > 4 * 1024 * 1024) {
      setPhoto("keep");
      setPhotoError("Elegí una imagen JPG, PNG o WebP de hasta 4 MiB.");
    } else {
      setPhoto({ file: action, preview: URL.createObjectURL(action) });
    }
  }
  const haircut = services.find(item => item.active);
  const activeBarbers = barbers.filter(item => item.active);
  const preferred = activeBarbers.find(item => item.id === selectedBarber) ?? activeBarbers[0];
  const [date, setDate] = useState(day?.date ?? booking?.date ?? "");
  const [time, setTime] = useState(booking?.time.slice(0,5) ?? "");
  const [barberId, setBarberId] = useState(booking ? booking.barber_id : preferred?.id ?? "");
  const [status, setStatus] = useState(booking?.status ?? "confirmed");
  const cancelled = booking && status === "cancelled";
  const keepOriginal = booking && (cancelled || (booking.status === status &&
    booking.date === date && booking.time.slice(0,5) === time && booking.barber_id === barberId));
  const serviceId = keepOriginal ? booking.service_id : haircut?.id;
  const duration = keepOriginal ? booking.duration : haircut?.duration;
  const primary = row && "is_primary" in row && row.is_primary;
  const needsName = section !== "days" && section !== "services";
  const canDelete = row && section !== "services" && !primary;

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
    const active = primary || fields.has("active");
    const opens = get("opens") || "10:00";
    const closes = get("closes") || "20:00";
    if (!removing) {
      if (needsName && !name) return setError("Ingresá un nombre.");
      if (section === "bookings" && !serviceId) return setError("El servicio Corte no está disponible.");
      if (section === "products" && photoError) return;
      if (section === "days" && !closed && opens >= closes) return setError("El cierre debe ser posterior a la apertura.");
    }

    const body = {
      products: { name, category: get("category"), description: get("description"), price, active,
        ...(photo === "remove" ? { image_url: "" } : {}) },
      services: { price },
      barbers: { name, active, notification_email: get("notification_email") || null },
      days: { date, opens, closes, closed },
      bookings: {
        name, email: get("email"), whatsapp: get("whatsapp"), status, duration,
        date: cancelled ? booking.date : date,
        time: cancelled ? booking.time.slice(0,5) : time,
        barber_id: cancelled ? booking.barber_id : barberId, service_id: serviceId,
      },
    }[section];

    setBusy(true);
    setError("");
    try {
      let payload: FormData | string | undefined;
      if (!removing && section === "products" && typeof photo === "object") {
        payload = new FormData();
        payload.set("product", JSON.stringify(body));
        payload.set("image", photo.file);
      } else if (!removing) {
        payload = JSON.stringify(body);
      }
      const response = await fetch(`/api/admin/${section}${row ? "/" + row.id : ""}`, {
        method: removing ? "DELETE" : row ? "PATCH" : "POST",
        headers: payload instanceof FormData ? undefined : { "Content-Type": "application/json" },
        body: payload,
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
          {needsName && <label>Nombre
            <input name="name" maxLength={100} required defaultValue={row && "name" in row ? row.name : ""}/>
          </label>}
          {section === "barbers" && <>
            <label>Correo para avisos de turnos (opcional)
              <input name="notification_email" type="email" maxLength={254} autoComplete="off"
                aria-describedby="mail-help"
                defaultValue={row && "is_primary" in row ? row.notification_email ?? "" : ""}/>
            </label>
            <small id="mail-help">Se usa solo cuando el barbero no tiene una cuenta vinculada. Si tiene una, los avisos van a su correo verificado.</small>
          </>}
          {section === "products" && <>
            <label>Categoría
              <select name="category" defaultValue={product?.category}>
                <option value="remera">Remera</option><option value="perfume">Perfume</option>
              </select>
            </label>
            <label>Descripción<textarea name="description" maxLength={2000} rows={3} defaultValue={product?.description}/></label>
            <div className={s.photo}>
              <label>Foto del producto
                <input ref={photoInput} name="image" type="file" accept={photoTypes.join(",")}
                  aria-invalid={!!photoError} aria-describedby={photoError ? "photo-error" : "photo-help"}
                  onChange={event => {
                    const file = event.currentTarget.files?.[0];
                    changePhoto(file ?? "keep");
                  }}/>
              </label>
              {photoError ? <small id="photo-error" role="alert">{photoError}</small> :
                <small id="photo-help">JPG, PNG o WebP de hasta 4 MiB. Se sube al guardar.</small>}
              <div className={s.photoActions}>
                {preview && <Image key={preview} unoptimized src={preview} width={68} height={68}
                  alt="Vista previa de la foto del producto" onError={() => {
                    if (typeof photo === "object") setPhotoError("No se pudo abrir la imagen. Elegí otra foto.");
                  }}/>}
                {preview && <button type="button" onClick={() => changePhoto("remove")}>Quitar foto</button>}
                {(photoError || (product?.image_url && photo !== "keep")) &&
                  <button type="button" onClick={() => changePhoto("keep")}>
                    {product?.image_url ? "Mantener foto original" : "Descartar selección"}
                  </button>}
                <small aria-live="polite">{photo === "remove" && product?.image_url ? "La foto se quitará al guardar." : ""}</small>
              </div>
            </div>
          </>}
          {section === "services" && <strong>Corte · 45 min</strong>}
          {(section === "services" || section === "products") && <>
            <label>Precio (ARS)
              <input type="number" min={0} max={9999999999.99} step="0.01" name="price" required defaultValue={row && "price" in row ? row.price : ""}/>
            </label>
          </>}
          {(section === "products" || section === "barbers") &&
            <label className={s.check}><input type="checkbox" name="active" disabled={primary}
              defaultChecked={primary || (row && "active" in row ? row.active : true)}/>Activo</label>}
          {(section === "days" || section === "bookings") && <label>Fecha
            <input type="date" name="date" required disabled={cancelled} value={cancelled ? booking.date : date} onChange={e => setDate(e.target.value)}/>
          </label>}
          {section === "days" && <>
            <label className={s.check}><input type="checkbox" checked={closed} onChange={e => setClosed(e.target.checked)}/>Cerrado todo el día</label>
            <div className={s.pair} hidden={closed}>
              <label>Apertura<input type="time" name="opens" required={!closed} defaultValue={day?.opens.slice(0,5) ?? "10:00"}/></label>
              <label>Cierre<input type="time" name="closes" required={!closed} defaultValue={day?.closes.slice(0,5) ?? "20:00"}/></label>
            </div>
          </>}
          {section === "bookings" && <>
            <strong>{serviceId === haircut?.id ? "Corte" : "Servicio anterior"} · {duration} min</strong>
            <label>Barbero
              <select name="barber_id" required={booking?.barber_id !== null || !keepOriginal} disabled={cancelled} value={(cancelled ? booking.barber_id : barberId) ?? ""}
                onChange={e => setBarberId(e.target.value || null)}>
                {booking?.barber_id === null && <option value="">Sin barbero · Antes {booking.former_barber_name}</option>}
                {barbers.filter(item => item.active || item.id === booking?.barber_id).map(item =>
                  <option key={item.id} value={item.id}>{item.name}{!item.active && " (inactivo)"}</option>)}
              </select>
            </label>
            <label>Hora (Argentina)<input type="time" name="time" required disabled={cancelled}
              value={cancelled ? booking.time.slice(0,5) : time} onChange={e => setTime(e.target.value)}/></label>
            <label>Correo electrónico<input type="email" name="email" required defaultValue={booking?.email}/></label>
            <label>WhatsApp<input type="tel" name="whatsapp" required defaultValue={booking?.whatsapp}/></label>
            <label>Estado<select name="status" value={status} onChange={e => setStatus(e.target.value === "confirmed" ? "confirmed" : "cancelled")}>
              <option value="confirmed">Confirmado</option><option value="cancelled">Cancelado</option>
            </select></label>
          </>}
        </fieldset>
        {removing && row && <p>¿Eliminar «{"name" in row ? row.name : row.date}»{"time" in row && ` del ${row.date} a las ${row.time.slice(0,5)}`}? Esta acción es permanente.</p>}
        {removing && section === "barbers" && <p>Se revocará su acceso. Sus turnos se conservarán sin barbero asignado.</p>}
        {error && <p role="alert">{error}</p>}
        <div className={s.actions}>
          {canDelete && !removing && <button type="button" className={s.danger} disabled={busy}
            onClick={() => { setError(""); setRemoving(true); }}><Trash2 size={16}/>Eliminar</button>}
          <button type="button" disabled={busy} onClick={() => {
            if (!removing) return close();
            setError("");
            setRemoving(false);
          }}>{removing ? "Volver" : "Cancelar"}</button>
          <button type="submit" className={removing ? s.danger : s.gold} disabled={busy || (!removing && !!photoError)}>
            {busy ? "Procesando…" : removing ? "Sí, eliminar" : "Guardar"}
          </button>
        </div>
      </form>
    </dialog>
  );
}

