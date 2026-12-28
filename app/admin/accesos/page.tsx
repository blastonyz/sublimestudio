"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowLeft, Mail, RefreshCw, UserPlus } from "lucide-react";
import panel from "../admin.module.css";
import styles from "./accesos.module.css";

type Barber = {
  id: string;
  name: string;
  active: boolean;
  email: string | null;
  user_id: string | null;
};

type Account = { user_id: string; email: string; verified: boolean; role: "CUSTOMER" | "ADMIN" };
type Change = { user_id: string; barber_id: string };
const endpoint = "/api/admin/access";

export default function AccessPage() {
  const [rows, setRows] = useState<Barber[]>([]);
  const [version, setVersion] = useState(0);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [userId, setUserId] = useState("");
  const [barberId, setBarberId] = useState("");
  const [email, setEmail] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    async function load() {
      try {
        const response = await fetch(endpoint, { cache: "no-store", signal });
        const data = await response.json().catch(() => null);
        if (signal.aborted) return;
        if (!response.ok || !Array.isArray(data?.barbers) || !Array.isArray(data?.accounts)) {
          setAccounts([]);
          setError(data?.error || "No se pudieron cargar los accesos.");
          setRows([]);
          return;
        }
        setRows(data.barbers);
        setAccounts(data.accounts);
        setUserId("");
        setBarberId("");
      } catch {
        if (!signal.aborted) {
          setAccounts([]);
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
  const eligible = accounts.some(account => account.verified && account.role === "CUSTOMER");

  function refresh(message = "") {
    setNotice(message);
    setError("");
    setLoading(true);
    setVersion(value => value + 1);
  }

  async function invite() {
    if (busy || !email.trim()) return;
    setSaving("invite");
    setError("");
    setNotice("");
    try {
      const response = await fetch(`${endpoint}/invite`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim().toLowerCase() }),
      });
      const data = await response.json().catch(() => null);
      if (!response.ok || data?.ok !== true) {
        setError(data?.error || "No se pudo confirmar la invitación. Actualizá la lista.");
        return;
      }
      setEmail("");
      refresh("Invitación enviada. Cuando se verifique el correo, pulsá Actualizar y vinculá la cuenta.");
    } catch {
      setError("Se perdió la conexión. Actualizá la lista antes de volver a invitar.");
    } finally {
      setSaving("");
    }
  }

  async function change(payload: Change, grant: boolean) {
    if (busy) return;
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
      <h2 className={styles.title}>Invitar a una cuenta nueva</h2>
      <p>El barbero recibirá un enlace para verificar su correo y crear su contraseña. La invitación no da acceso a la agenda.</p>
      <form id="invitar" className={`${styles.form} ${styles.invite}`} onSubmit={event => {
        event.preventDefault();
        invite();
      }}>
        <label>Correo electrónico
          <input name="email" type="email" required maxLength={254} autoComplete="off"
            value={email} disabled={busy} onChange={event => setEmail(event.target.value)} />
        </label>
        <button className={panel.gold} type="submit" disabled={busy || !email.trim()}>
          <Mail size={17} />{saving === "invite" ? "Enviando…" : "Enviar invitación"}
        </button>
      </form>
      {error && <p role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
      <h2 className={styles.title}>Vincular cuenta</h2>
      <p>Elegí una cuenta verificada y un barbero activo. Las reservas de invitados no crean cuentas.</p>
      <form id="autorizar" className={styles.form} onSubmit={event => {
        event.preventDefault();
        if (userId && free.some(row => row.id === barberId)) {
          change({ user_id: userId, barber_id: barberId }, true);
        }
      }}>
        <label>Cuenta registrada
          <select name="user_id" required value={userId} disabled={busy || !accounts.length}
            onChange={event => setUserId(event.target.value)}>
            <option value="">Seleccioná una cuenta</option>
            {accounts.map(account => (
              <option key={account.user_id} value={account.user_id} disabled={!account.verified || account.role === "ADMIN"}>
                {account.email}{account.role === "ADMIN" ? " · ADMIN" : !account.verified ? " · Pendiente de verificación" : ""}
              </option>
            ))}
          </select>
        </label>
        <label>Barbero
          <select name="barber_id" required value={barberId} disabled={busy || !free.length}
            onChange={event => setBarberId(event.target.value)}>
            <option value="">Seleccioná un barbero</option>
            {free.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}
          </select>
        </label>
        <button className={panel.gold} type="submit" disabled={busy || !barberId || !userId}>
          <UserPlus size={17} />{saving === "grant" ? "Autorizando…" : "Autorizar acceso"}
        </button>
      </form>
      {loading ? <p role="status">Cargando accesos…</p> : (rows.length > 0 || !error) && (
        <section id="asignaciones" aria-labelledby="titulo-asignaciones">
          {!eligible && <p>No hay cuentas disponibles. Tras la verificación del correo, pulsá Actualizar. Las cuentas ADMIN conservan sus permisos.</p>}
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
                    change({ user_id: row.user_id, barber_id: row.id }, false);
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
