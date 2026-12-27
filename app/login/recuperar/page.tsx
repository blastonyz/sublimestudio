"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { recoveryClient } from "../recovery-client";
import styles from "../login.module.css";

export default function Recover() {
  const [pending, setPending] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const email = String(new FormData(event.currentTarget).get("email")).trim();
    setPending(true);
    setError("");
    try {
      const client = recoveryClient();
      if (!client) return setError("La recuperación todavía no está configurada.");
      const { error } = await client.auth.resetPasswordForEmail(email, {
        redirectTo: window.location.origin + "/login/restablecer",
      });
      if (error?.status === 429) return setError("Esperá unos minutos antes de pedir otro enlace.");
      if (error && error.code !== "user_not_found") {
        return setError("No pudimos solicitar el enlace. Intentá de nuevo más tarde.");
      }
      setSent(true);
    } catch {
      setError("Revisá tu conexión y volvé a intentar.");
    } finally {
      setPending(false);
    }
  }

  return <main className={styles.main}>
    <section className={styles.panel}>
      <span>Sublime Studio</span>
      <h1>{sent ? "Revisá tu correo" : "Recuperá tu contraseña"}</h1>
      {sent ? <p role="status">Si existe una cuenta con ese correo, recibirás un enlace. Abrilo en este mismo navegador para elegir una contraseña nueva.</p> :
        <form method="post" className={styles.form} onSubmit={submit}>
          <label>Correo electrónico
            <input name="email" type="email" autoComplete="email" required maxLength={254}/>
          </label>
          {error && <p role="alert">{error}</p>}
          <button disabled={pending}>{pending ? "Enviando…" : "Enviar enlace"}</button>
        </form>}
      <Link href="/login">Volver al ingreso</Link>
    </section>
  </main>;
}
