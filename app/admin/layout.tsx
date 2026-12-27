import Link from "next/link";
import { redirect } from "next/navigation";
import { isAdmin } from "@/auth";
import { logout } from "@/app/login/actions";
import styles from "@/app/login/login.module.css";

export const dynamic = "force-dynamic";

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  if (!(await isAdmin())) redirect("/login");
  return (
    <>
      <form action={logout} className={styles.bar}>
        <span>Sublime Studio</span>
        <div className={styles.barActions}>
          <Link href="/admin/accesos">Accesos</Link>
          <button>Cerrar sesión</button>
        </div>
      </form>
      {children}
    </>
  );
}
