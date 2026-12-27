"use client";

import { useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import styles from "./login.module.css";
import { recoveryClient } from "./recovery-client";

export default function PasswordForm({ recovery = false }: { recovery?: boolean }) {
  const verified = useRef<SupabaseClient | null>(null);
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const [done, setDone] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const form = new FormData(event.currentTarget);
    const password = String(form.get("password") ?? "");
    if (password !== form.get("repeat")) return setError("Las contraseñas no coinciden.");
    setPending(true);
    setError("");
    try {
      if (!verified.current && recovery) {
        const code = new URLSearchParams(window.location.search).get("code");
        const client = recoveryClient();
        if (!client || !code) return setError("Abrí el enlace del correo o solicitá uno nuevo.");
        const { data, error } = await client.auth.exchangeCodeForSession(code);
        window.history.replaceState(null, "", window.location.pathname);
        if (error || !data.session) {
          return setError("El enlace venció, ya se usó o se abrió en otro navegador. Pedí uno nuevo.");
        }
        verified.current = client;
      } else if (!verified.current) {
        const hash = new URLSearchParams(window.location.hash.slice(1)).get("token_hash");
        if (!hash) return setError("Abrí el enlace de invitación que recibiste por correo.");
        const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
        const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
        if (!url || !key) return setError("El acceso todavía no está configurado.");
        const client = createClient(url, key, {
          auth: { persistSession: false, detectSessionInUrl: false, autoRefreshToken: false },
        });
        const { data, error } = await client.auth.verifyOtp({ type: "invite", token_hash: hash });
        if (error || !data.session) return setError("La invitación venció o ya se usó. Pedí una nueva.");
        verified.current = client;
        window.history.replaceState(null, "", window.location.pathname);
      }
      const { error } = await verified.current.auth.updateUser({ password });
      if (error) return setError("No pudimos guardar la contraseña. Probá con otra más segura.");
      const client = verified.current;
      verified.current = null;
      setDone(true);
      await client.auth.signOut({ scope: recovery ? "global" : "local" });
    } catch {
      setError("Revisá tu conexión y volvé a intentar.");
    } finally {
      setPending(false);
    }
  }

  return <main className={styles.main}>
    <section className={styles.panel}>
      <span>Sublime Studio</span>
      <h1>{done ? "Contraseña guardada" : recovery ? "Nueva contraseña" : "Creá tu contraseña"}</h1>
      {!done && <form method="post" className={styles.form} onSubmit={submit}>
        <label>Contraseña (mínimo 12 caracteres)
          <input name="password" type="password" autoComplete="new-password" required minLength={12}/>
        </label>
        <label>Repetí la contraseña
          <input name="repeat" type="password" autoComplete="new-password" required minLength={12}/>
        </label>
        {error && <p role="alert">{error}</p>}
        <button disabled={pending}>{pending ? "Guardando…" : "Guardar contraseña"}</button>
      </form>}
      <nav className={styles.links}>
        {recovery && !done && <Link href="/login/recuperar">Pedir otro enlace</Link>}
        <Link href="/login">Iniciar sesión</Link>
      </nav>
    </section>
  </main>;
}
