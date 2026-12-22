import type { Metadata } from "next"
import "@fontsource/barlow-condensed/latin-700.css"
import "@fontsource/dm-sans/latin-400.css"
import "@fontsource/dm-sans/latin-700.css"
import "./globals.css"

export const metadata: Metadata = {
  title: "Sublime Studio · Barbería",
  description: "Reservá tu turno de barbería y descubrí las remeras y perfumes de Sublime Studio.",
}

export default function Layout({ children }: { children: React.ReactNode }) {
  return <html lang="es-AR"><body>{children}</body></html>
}
