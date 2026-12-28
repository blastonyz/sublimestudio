import Link from "next/link";
import { redirect } from "next/navigation";
import { auth, authConfigured } from "@/auth";
import { logout } from "./actions";
import LoginForm from "./form";
import RegisterForm from "./register-form";
import styles from "./login.module.css";

export const dynamic = "force-dynamic";

export const metadata = { title: "Ingresar | Sublime Studio" };

export default async function LoginPage({ searchParams }: {
  searchParams: Promise<{ modo?: string; code?: string; error?: string }>;
}) {
  const params = await searchParams;
  // Supabase ya verificó el correo. La sesión del panel la inicia NextAuth.
  if (params.code) redirect("/login");
  const registering = params.modo === "registro";
  const configured = authConfigured();
  const user = configured ? (await auth())?.user : null;
  if (user?.role === "ADMIN") redirect("/admin");
  if (user?.role === "BARBER") redirect("/barbero");

  return (
    <main className={styles.main}>
      <section className={styles.panel}>
        <span>Sublime Studio</span>
        <h1>{user ? "Tu cuenta" : "Acceso del equipo"}</h1>
        {configured && !user && (
          <nav aria-label="Acceso del equipo" className={styles.modes}>
            <Link href="/login" aria-current={!registering ? "page" : undefined}>Iniciar sesión</Link>
            <Link href="/login?modo=registro" aria-current={registering ? "page" : undefined}>Registrarse</Link>
          </nav>
        )}
        {params.error && <p role="alert">El enlace no es válido o venció. Revisá tu correo o recuperá tu contraseña.</p>}
        {!configured ? (
          <p>El acceso todavía no está configurado.</p>
        ) : user ? (
          <form action={logout} className={styles.form}>
            <strong>{user.email}</strong>
            <p>{user.role === "CUSTOMER"
              ? "Tu cuenta todavía no tiene una agenda asignada. Pedile al administrador que vincule tu correo con tu perfil de barbero."
              : "No pudimos verificar tus permisos. Volvé a intentarlo más tarde."}</p>
            {user.role === "CUSTOMER" && <a href="/login">Volver a comprobar acceso</a>}
            <button>Cerrar sesión</button>
          </form>
        ) : registering ? <RegisterForm /> : <LoginForm />}
        <nav className={styles.links}>
          {configured && !user && !registering && <Link href="/login/recuperar">Olvidé mi contraseña</Link>}
          <Link href="/">Volver al inicio</Link>
        </nav>
      </section>
    </main>
  );
}
