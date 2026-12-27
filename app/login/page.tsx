import Link from "next/link";
import { redirect } from "next/navigation";
import { auth, authConfigured } from "@/auth";
import { logout } from "./actions";
import LoginForm from "./form";
import styles from "./login.module.css";

export const dynamic = "force-dynamic";

export const metadata = { title: "Ingresar | Sublime Studio" };

export default async function LoginPage() {
  const configured = authConfigured();
  const user = configured ? (await auth())?.user : null;
  if (user?.role === "ADMIN") redirect("/admin");
  if (user?.role === "BARBER") redirect("/barbero");

  return (
    <main className={styles.main}>
      <section className={styles.panel}>
        <span>Sublime Studio</span>
        <h1>{user ? "Tu cuenta" : "Iniciá sesión"}</h1>
        {!configured ? (
          <p>El acceso todavía no está configurado.</p>
        ) : user ? (
          <form action={logout} className={styles.form}>
            <strong>{user.email}</strong>
            <p>{user.role === "CUSTOMER"
              ? "Tu cuenta de cliente no tiene acceso al panel de administración."
              : "No pudimos verificar tus permisos. Volvé a intentarlo más tarde."}</p>
            <button>Cerrar sesión</button>
          </form>
        ) : <LoginForm />}
        <nav className={styles.links}>
          {configured && !user && <Link href="/login/recuperar">Olvidé mi contraseña</Link>}
          <Link href="/">Volver al inicio</Link>
        </nav>
      </section>
    </main>
  );
}
