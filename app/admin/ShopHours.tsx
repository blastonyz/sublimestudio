"use client"

import { useEffect, useState } from "react"
import type { Day } from "@/lib/types"
import s from "./admin.module.css"

type Hours = Pick<Day, "opens" | "closes" | "closed">
const names = ["Lunes","Martes","Miércoles","Jueves","Viernes","Sábado","Domingo"]
const endpoint = "/api/admin/shop-hours"

export default function ShopHours() {
  const [week, setWeek] = useState<Hours[]>([])
  const [saved, setSaved] = useState<Hours[]>([])
  const [error, setError] = useState("")
  const [success, setSuccess] = useState(false)
  const [saving, setSaving] = useState(false)
  const [revision, retry] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    async function load() {
      try {
        const response = await fetch(endpoint, { cache: "no-store", signal: controller.signal })
        if (!response.ok) throw new Error()
        const data = await response.json()
        if (!controller.signal.aborted) {
          setWeek(data)
          setSaved(data)
        }
      } catch {
        if (!controller.signal.aborted) setError("No pudimos cargar la semana.")
      }
    }
    void load()
    return () => controller.abort()
  }, [revision])

  function edit(index: number, patch: Partial<Hours>) {
    setWeek(week.map((day,i) => i === index ? {...day,...patch} : day))
    setSuccess(false)
    setError("")
  }

  async function save() {
    setSaving(true)
    setError("")
    try {
      const response = await fetch(endpoint, {
        method: "PUT", headers: {"Content-Type":"application/json"}, body: JSON.stringify(week),
      })
      const data = await response.json()
      if (!response.ok) return setError(data.error || "No se pudieron guardar los horarios.")
      setSaved(data)
      setSuccess(true)
    } catch {
      setError("No pudimos guardar la semana. Revisá tu conexión.")
    } finally {
      setSaving(false)
    }
  }

  const dirty = JSON.stringify(week) !== JSON.stringify(saved)
  return <form onSubmit={event => { event.preventDefault(); void save() }}>
    <h2>Horarios generales</h2>
    <p>Hora de Argentina. Los turnos duran 45 minutos. Cada barbero puede acotar su disponibilidad dentro de estos horarios.</p>
    <div className={s.week}>
      {week.map((day,i) => <fieldset key={names[i]} disabled={saving}>
        <legend>{names[i]}</legend>
        <label><input type="checkbox" checked={!day.closed} onChange={() => edit(i, {closed: !day.closed})}/>
          {day.closed ? "Cerrado" : "Abierto"}</label>
        <label>Desde<input type="time" required disabled={day.closed} value={day.opens}
          onChange={event => edit(i,{opens:event.target.value})}/></label>
        <label>Hasta<input type="time" required disabled={day.closed} value={day.closes}
          onChange={event => edit(i,{closes:event.target.value})}/></label>
      </fieldset>)}
    </div>
    {error && <p role="alert">{error}</p>}
    {success && <p role="status">Horarios generales guardados.</p>}
    {week.length ? <div className={s.actions}>
      <button className={s.gold} disabled={!dirty || saving}>{saving ? "Guardando…" : "Guardar semana"}</button>
      <button type="button" disabled={!dirty || saving} onClick={() => { setWeek(saved); setError("") }}>Descartar</button>
    </div> : error ? <button type="button" onClick={() => { setError(""); retry(n=>n+1) }}>Reintentar</button> : <p>Cargando semana…</p>}
  </form>
}
