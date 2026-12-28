"use client";

import { useEffect, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import styles from "./agenda.module.css";

type Slot = { from: string; to: string };
type Day = Slot[] | null;
const days = ["Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado", "Domingo"];
const endpoint = "/api/barber/hours";

function minutes(time: string) {
  const [hour, minute] = time.split(":").map(Number);
  return hour * 60 + minute;
}

function validate(day: Day) {
  if (!day) return "";
  for (const [index, { from, to }] of day.entries()) {
    if (!from || !to) return "Completá ambas horas.";
    if (minutes(to) - minutes(from) < 45) return "Cada tramo debe durar al menos 45 minutos.";
    if (index && from < day[index - 1].to) return "El segundo tramo debe empezar al terminar el primero o después.";
  }
  return "";
}

async function readWeek(response: Response): Promise<Day[]> {
  if (!response.ok) throw new Error();
  const { week } = await response.json();
  if (!Array.isArray(week) || week.length !== days.length) throw new Error();
  return week;
}

export default function Hours() {
  const [week, setWeek] = useState<Day[]>();
  const [saved, setSaved] = useState<Day[]>();
  const [revision, setRevision] = useState(0);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState(false);
  const errors = week?.map(validate);
  const dirty = JSON.stringify(week) !== JSON.stringify(saved);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    fetch(endpoint, { cache: "no-store", signal })
      .then(readWeek)
      .then(data => {
        if (signal.aborted) return;
        setWeek(data);
        setSaved(data);
      })
      .catch(() => {
        if (!signal.aborted) setError("No pudimos cargar tus horarios.");
      });
    return () => controller.abort();
  }, [revision]);

  function edit(next: Day[]) {
    setWeek(next);
    setSuccess(false);
    setError("");
  }

  async function save() {
    if (!week || !dirty || saving || errors?.some(Boolean)) return;
    setSaving(true);
    setError("");
    try {
      const response = await fetch(endpoint, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ week }),
      });
      const data = await readWeek(response);
      setWeek(data);
      setSaved(data);
      setSuccess(true);
    } catch {
      setError("No pudimos guardar tus horarios. Volvé a intentar.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className={styles.hours} aria-labelledby="hours-title" data-testid="barber-hours">
      <h2 id="hours-title">Mis horarios semanales</h2>
      <p>Solo se ofrecen turnos cuando tu horario coincide con el del local. Los turnos existentes se mantienen.</p>
      <p>Hora de Argentina · Hasta dos tramos por día de al menos 45 minutos cada uno.</p>
      {!week && !error && <p role="status">Cargando horarios…</p>}
      {week?.map((day, i) => {
        const name = days[i];
        const id = `hours-${i}`;
        const mode = day === null ? "inherit" : day.length ? "custom" : "closed";
        function change(value: Day) {
          edit(week!.map((current, index) => index === i ? value : current));
        }
        return (
          <fieldset key={name} disabled={saving} aria-label={name} data-testid={id}>
            <div className={styles.day}>
              <label htmlFor={id}>{name}</label>
              <select id={id} value={mode} onChange={event => {
                const value = event.target.value;
                change(value === "inherit" ? null : value === "closed" ? [] : [{ from: "10:00", to: "14:00" }]);
              }}>
                <option value="inherit">Horario del local</option>
                <option value="closed">Cerrado</option>
                <option value="custom">Horario propio</option>
              </select>
              {!!day?.length && (
                <div className={styles.slots}>
                  {day.map((slot, j) => (
                    <div key={j} className={styles.slot}>
                      {(["from", "to"] as const).map(field => (
                        <label key={field}>
                          {field === "from" ? "Desde" : "Hasta"}
                          <input type="time" value={slot[field]} required
                            data-testid={`${id}-${j}-${field}`}
                            aria-label={`${name}, tramo ${j + 1}, ${field === "from" ? "desde" : "hasta"}`}
                            aria-invalid={!!errors?.[i]}
                            aria-describedby={errors?.[i] ? id + "-error" : undefined}
                            onChange={event => change(day.map((item, k) =>
                              k === j ? { ...item, [field]: event.target.value } : item
                            ))}
                          />
                        </label>
                      ))}
                      {day.length === 2 && (
                        <button className={styles.button} aria-label={`Quitar tramo ${j + 1}`}
                          onClick={() => change(day.filter((_, k) => j !== k))}>
                          <Trash2 size={16} aria-hidden />
                        </button>
                      )}
                    </div>
                  ))}
                  {day.length === 1 && (
                    <button className={styles.button} onClick={() => change([...day, { from: "", to: "" }])}>
                      <Plus size={16} aria-hidden /> Agregar tramo
                    </button>
                  )}
                  {errors?.[i] && <span role="alert" id={id + "-error"}>{errors[i]}</span>}
                </div>
              )}
            </div>
          </fieldset>
        );
      })}
      <div className={styles.row}>
        {error && <span role="alert">{error}</span>}
        {!week && error && (
          <button className={styles.button} onClick={() => { setError(""); setRevision(r => r + 1); }}>Reintentar</button>
        )}
        {saved && (
          <>
            {!error && <span role="status">{success ? "Horarios guardados." : dirty ? "Cambios sin guardar" : ""}</span>}
            <div className={styles.actions}>
              <button className={styles.button} disabled={!dirty || saving} onClick={() => edit(saved)}>Descartar</button>
              <button className={styles.button} data-testid="hours-save"
                disabled={!dirty || saving || errors?.some(Boolean)} onClick={save}>
                {saving ? "Guardando…" : "Guardar horarios"}
              </button>
            </div>
          </>
        )}
      </div>
    </section>
  );
}
