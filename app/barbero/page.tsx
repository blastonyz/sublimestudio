import { redirect } from "next/navigation";
import { auth, authConfigured } from "@/auth";
import { logout } from "@/app/login/actions";
import Agenda from "./Agenda";
import BookingAlerts from "@/components/BookingAlerts";
import Hours from "./Hours";
import styles from "./agenda.module.css";

export const dynamic = "force-dynamic";
export const metadata = { title: "Mi agenda | Sublime Studio" };

export default async function BarberPage() {
  if (!authConfigured() || (await auth())?.user?.role !== "BARBER") {
    redirect("/login");
  }

  return (
    <main className={styles.panel}>
      <header className={styles.row}>
        <strong>Sublime Studio</strong>
        <BookingAlerts />
        <form action={logout}>
          <button className={styles.button}>Cerrar sesión</button>
        </form>
      </header>
      <Agenda />
      <Hours />
    </main>
  );
}
