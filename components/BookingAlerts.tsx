"use client"

import { useEffect, useRef, useState } from "react"
import { useRouter } from "next/navigation"
import { createClient } from "@supabase/supabase-js"
import { Bell, BellOff, Volume2, VolumeX, X } from "lucide-react"
import styles from "./BookingAlerts.module.css"

const labels = {
  created: "Nuevo turno", cancelled: "Turno cancelado", rescheduled: "Turno reprogramado",
  confirmed: "Turno confirmado", assigned: "Cambio de barbero", removed: "Turno retirado de tu agenda",
  deleted: "Turno eliminado",
}

async function chime(context: AudioContext) {
  if (context.state !== "running") await context.resume()
  const tone = context.createOscillator()
  const gain = context.createGain()
  const now = context.currentTime
  tone.frequency.value = 880
  gain.gain.setValueAtTime(0, now)
  gain.gain.linearRampToValueAtTime(0.13, now + 0.012)
  gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.5)
  tone.connect(gain).connect(context.destination)
  tone.start(now)
  tone.stop(now + 0.51)
}

export default function BookingAlerts() {
  const router = useRouter()
  const [connection, setConnection] = useState("Conectando")
  const [notice, setNotice] = useState("")
  const [sound, setSound] = useState(false)
  const [desktop, setDesktop] = useState(false)
  const [retry, setRetry] = useState(0)
  const audio = useRef<AudioContext | null>(null)
  const enabled = useRef(false)
  const native = useRef(false)
  const timer = useRef<number | undefined>(undefined)

  function show(text: string) {
    clearTimeout(timer.current)
    setNotice(text)
    timer.current = window.setTimeout(() => setNotice(""), 7000)
  }

  function toggleSound() {
    if (enabled.current) {
      enabled.current = false
      setSound(false)
      return
    }
    try {
      audio.current ??= new AudioContext()
      enabled.current = true
      setSound(true)
      void chime(audio.current).catch(() => {
        enabled.current = false
        setSound(false)
        show("El navegador bloqueó el sonido.")
      })
    } catch {
      show("Este navegador no permite activar el sonido.")
    }
  }

  async function toggleDesktop() {
    if (native.current) {
      native.current = false
      setDesktop(false)
      return
    }
    try {
      if (!("Notification" in window)) throw new Error()
      if (await Notification.requestPermission() !== "granted") {
        show("Permití las notificaciones en el navegador para recibir avisos del sistema.")
        return
      }
      const preview = new Notification("Sublime Studio", { body: "Avisos activados para esta pestaña.", silent: true })
      window.setTimeout(() => preview.close(), 3500)
      native.current = true
      setDesktop(true)
    } catch {
      show("En este navegador solo se mostrarán los avisos dentro del panel.")
    }
  }

  useEffect(() => () => {
    clearTimeout(timer.current)
    void audio.current?.close()
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    let stopped = false
    let expiry: number | undefined
    let debounce: number | undefined
    let disconnect: (() => void) | undefined
    const refresh = () => {
      clearTimeout(debounce)
      debounce = window.setTimeout(() => window.dispatchEvent(new Event("agenda:refresh")), 180)
    }
    function end() {
      stopped = true
      controller.abort()
      clearTimeout(expiry)
      clearTimeout(debounce)
      disconnect?.()
    }
    async function start() {
      const response = await fetch("/api/realtime", { cache: "no-store", signal: controller.signal })
      if (!response.ok) throw new Error()
      const { url, key, accessToken, topic, expiresAt } = await response.json()
      if (stopped) return
      const client = createClient(url, key, {
        accessToken: async () => accessToken,
        realtime: { vsn: "1.0.0" },
      })
      await client.realtime.setAuth(accessToken)
      if (stopped) return
      const channel = client.channel(topic, { config: { private: true } })
      disconnect = () => { void client.removeChannel(channel).finally(() => client.realtime.disconnect()) }
      expiry = window.setTimeout(() => {
        end()
        setConnection("Sesión vencida")
        window.dispatchEvent(new Event("agenda:refresh"))
      }, Math.max(0, expiresAt * 1000 - Date.now()))
      channel.on("broadcast", { event: "booking" }, ({ payload }) => {
        if (stopped || !payload) return
        refresh()
        const { kind, date, time } = payload
        if (!Object.hasOwn(labels, kind) || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d\d:\d\d$/.test(time)) return
        const text = labels[kind as keyof typeof labels] + " · " + date.split("-").reverse().join("/") + " · " + time
        show(text)
        if (enabled.current && audio.current) void chime(audio.current).catch(() => {
          enabled.current = false
          setSound(false)
        })
        if (native.current && document.hidden) {
          try {
            const alert = new Notification("Sublime Studio", { body: text, silent: enabled.current })
            alert.onclick = () => { window.focus(); alert.close() }
          } catch {
            native.current = false
            setDesktop(false)
          }
        }
      }).subscribe(status => {
        if (stopped) return
        if (status === "SUBSCRIBED") {
          setConnection("En vivo")
          refresh()
        } else {
          setConnection("Sin conexión")
        }
      })
    }
    void start().catch(() => { if (!stopped) setConnection("Sin conexión") })
    return end
  }, [retry])

  const live = connection === "En vivo"
  return <div className={styles.alerts}>
    <button type="button" className={styles.state} data-live={live}
      disabled={live || connection === "Conectando"} onClick={() => {
        if (connection === "Sesión vencida") return router.push("/login")
        setConnection("Conectando")
        setRetry(value => value + 1)
      }}>{connection}{connection === "Sin conexión" && " · Reintentar"}</button>
    <button type="button" aria-pressed={sound} onClick={toggleSound} title="Sonido de turnos">
      {sound ? <Volume2 size={17}/> : <VolumeX size={17}/>}Sonido
    </button>
    <button type="button" aria-pressed={desktop} onClick={toggleDesktop} title="Notificaciones del navegador">
      {desktop ? <Bell size={17}/> : <BellOff size={17}/>}Avisos
    </button>
    {notice && <div className={styles.toast} role="status">
      <Bell size={18}/>{notice}
      <button type="button" aria-label="Descartar aviso" onClick={() => setNotice("")}><X size={17}/></button>
    </div>}
  </div>
}
