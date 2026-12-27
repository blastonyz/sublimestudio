"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowLeft, RefreshCw, UserPlus } from "lucide-react";
import panel from "../admin.module.css";
import styles from "./accesos.module.css";

type Barber = {
  id: string;
  name: string;
  active: boolean;
  email: string | null;
  user_id: string | null;
};

type Change = { email: string; barber_id: string } | { user_id: string; barber_id: string };
const endpoint = "/api/admin/access";

export default function AccessPage() {
  const [rows, setRows] = useState<Barber[]>([]);
  const [version, setVersion] = useState(0);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [email, setEmail] = useState("");
  const [barberId, setBarberId] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    async function load() {
      try {
        const response = await fetch(endpoint, { cache: "no-store", signal });
        const data = await response.json().catch(() => null);
        if (signal.aborted) return;
        if (!response.ok || !Array.isArray(data)) {
          setError(data?.error || "No se pudieron cargar los accesos.");
          setRows([]);
          return;
        }
        setRows(data);
        setBarberId("");
      } catch {
        if (!signal.aborted) {
          setRows([]);
          setError("No se pudieron cargar los accesos. Revisá la conexión.");
        }
      } finally {
        if (!signal.aborted) setLoading(false);
      }
    }
    load();
    return () => controller.abort();
  }, [version]);

  const free = rows.filter(row => row.active && row.user_id === null);
  const assigned = rows.filter(row => row.user_id !== null);
  const busy = loading || !!saving;

  function refresh(message = "") {
    setNotice(message);
    setError("");
    setLoading(true);
    setVersion(value => value + 1);
  }

  async function change(payload: Change) {
    if (busy) return;
    const grant = "email" in payload;
    setSaving(grant ? "grant" : payload.barber_id);
    setError("");
    setNotice("");
    try {
      const response = await fetch(endpoint, {
        method: grant ? "POST" : "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await response.json().catch(() => null);
      if (!response.ok || data?.ok !== true) {
        setError(data?.error || "No se pudo confirmar el cambio. Actualizá la lista.");
        return;
      }
      if (grant) setEmail("");
      refresh(grant ? "Acceso autorizado." : "Acceso revocado.");
    } catch {
      setError("Se perdió la conexión. Actualizá la lista para verificar el cambio.");
    } finally {
      setSaving("");
    }
  }

  return (
    <main className={panel.panel}>
      <div className={styles.toolbar}>
        <Link href="/admin"><ArrowLeft size={17} />Volver al panel</Link>
        <button disabled={busy} onClick={() => refresh()}><RefreshCw size={16} />Actualizar</button>
      </div>
      <header className={panel.head}><h1>Accesos de barberos</h1></header>
      <p>Ingresá el correo verificado de una cuenta de cliente existente para darle acceso como barbero.</p>
      <form id="autorizar" className={styles.form} onSubmit={event => {
        event.preventDefault();
        if (email.trim() && free.some(row => row.id === barberId)) {
          change({ email: email.trim(), barber_id: barberId });
        }
      }}>
        <label>Correo de la cuenta
          <input name="email" type="email" required autoComplete="off" placeholder="nombre@ejemplo.com"
            value={email} onChange={event => setEmail(event.target.value)} disabled={busy || !free.length} />
        </label>
        <label>Barbero
          <select name="barber_id" required value={barberId} disabled={busy || !free.length}
            onChange={event => setBarberId(event.target.value)}>
            <option value="">Seleccioná un barbero</option>
            {free.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}
          </select>
        </label>
        <button className={panel.gold} type="submit" disabled={busy || !barberId || !email.trim()}>
          <UserPlus size={17} />{saving === "grant" ? "Autorizando…" : "Autorizar acceso"}
        </button>
      </form>
      {error && <p role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
      {loading ? <p role="status">Cargando accesos…</p> : (rows.length > 0 || !error) && (
        <section id="asignaciones" aria-labelledby="titulo-asignaciones">
          {!free.length && <p>No hay barberos activos libres.</p>}
          <h2 id="titulo-asignaciones" className={styles.title}>Asignaciones</h2>
          {!assigned.length && <p>Todavía no hay accesos asignados.</p>}
          <div className={panel.list}>
            {assigned.map(row => (
              <article key={row.id} data-barber-id={row.id}>
                <strong>{row.name}{!row.active && <small> · Inactivo</small>}</strong>
                <span>{row.email || "Correo no disponible"}</span>
                <button className={panel.danger} disabled={busy} onClick={() => {
                  if (row.user_id && window.confirm(`¿Revocar el acceso de ${row.email || "esta cuenta"} a la agenda de ${row.name}?`)) {
                    change({ user_id: row.user_id, barber_id: row.id });
                  }
                }}>
                  {saving === row.id ? "Revocando…" : "Revocar acceso"}
                </button>
              </article>
            ))}
          </div>
        </section>
      )}
    </main>
  );
}
