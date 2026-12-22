"use client";

import { useActionState } from "react";
import { login } from "./actions";
import styles from "./login.module.css";

export default function LoginForm() {
  const [error, action, pending] = useActionState(login, "");
  return (
    <form action={action} className={styles.form}>
      <label>
        Correo electrónico
        <input type="email" name="email" autoComplete="email" required />
      </label>
      <label>
        Contraseña
        <input type="password" name="password" autoComplete="current-password" required />
      </label>
      {error && <p role="alert">{error}</p>}
      <button disabled={pending}>{pending ? "Ingresando…" : "Ingresar"}</button>
    </form>
  );
}
