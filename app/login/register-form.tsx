"use client";

import { useState, type FormEvent } from "react";
import { createClient } from "@supabase/supabase-js";
import Link from "next/link";
import styles from "./login.module.css";

export default function RegisterForm() {
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const [sent, setSent] = useState(false);

  async function register(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const form = new FormData(event.currentTarget);
    const name = String(form.get("name") ?? "").trim();
    const email = String(form.get("email") ?? "").trim().toLowerCase();
    const password = String(form.get("password") ?? "");
    if (!name) return setError("Ingresá tu nombre.");
    if (password !== form.get("repeat")) return setError("Las contraseñas no coinciden.");
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if (!url || !key) return setError("El registro todavía no está configurado.");
    setError("");
    setPending(true);
    try {
      const client = createClient(url, key, {
        auth: { flowType: "pkce", persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      });
      const { error } = await client.auth.signUp({
        email, password,
        options: { data: { name }, emailRedirectTo: window.location.origin + "/login" },
      });
      if (error?.status === 429) return setError("Esperá unos minutos antes de volver a registrarte.");
      if (error?.code === "weak_password") return setError("Elegí una contraseña más segura.");
      if (error && error.code !== "user_already_exists" && error.code !== "email_exists") {
        return setError("No pudimos completar el registro. Revisá los datos y volvé a intentar.");
      }
      setSent(true);
    } catch {
      setError("Revisá tu conexión y volvé a intentar.");
    } finally {
      setPending(false);
    }
  }

  if (sent) return (
    <div role="status">
      <h2>Revisá tu correo</h2>
      <p className={styles.note}>Si la cuenta es nueva, confirmá tu correo con el enlace que te enviamos. Después pedile al administrador que te asigne tu agenda.</p>
      <p>Si ya tenés cuenta, iniciá sesión o <Link href="/login/recuperar">recuperá tu contraseña</Link>.</p>
    </div>
  );

  return (
    <form method="post" onSubmit={register} className={styles.form}>
      <p className={styles.note}>Creá tu cuenta sin invitación. Una vez que confirmes tu correo, el administrador podrá habilitar tu agenda.</p>
      <label>Nombre y apellido
        <input name="name" autoComplete="name" maxLength={100} required />
      </label>
      <label>Correo electrónico
        <input name="email" type="email" autoComplete="email" maxLength={254} required />
      </label>
      <label>Contraseña (mínimo 12 caracteres)
        <input name="password" type="password" autoComplete="new-password" minLength={12} required />
      </label>
      <label>Repetí la contraseña
        <input name="repeat" type="password" autoComplete="new-password" minLength={12} required />
      </label>
      {error && <p role="alert">{error}</p>}
      <button disabled={pending}>{pending ? "Creando cuenta…" : "Crear cuenta"}</button>
    </form>
  );
}
