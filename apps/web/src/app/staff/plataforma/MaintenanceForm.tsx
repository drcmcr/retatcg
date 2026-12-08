"use client";
import { useState } from "react";
import { setMaintenance } from "@/actions/staff";
import { useAction } from "@/components/client";
import { Icon } from "@/components/Icon";

const MINUTES = [15, 30, 60, 120];

/** Encender o apagar el modo mantenimiento. */
export function MaintenanceForm({ on, message, until }: { on: boolean; message: string | null; until: string | null }) {
  const [msg, setMsg] = useState(message ?? "");
  const [mins, setMins] = useState(30);
  const { run, pending } = useAction();
  const hhmm = until ? new Intl.DateTimeFormat("es-MX", { timeZone: "America/Mexico_City", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(until)) : null;
  if (on) {
    return (
      <div className="col" style={{ gap: 10 }}>
        <span className="hint" style={{ color: "var(--warn)" }}><Icon name="warn" size={16} />Activo. Los jugadores ven la página de mantenimiento{hhmm ? ` (vuelve a las ${hhmm})` : ""}. Tú sigues entrando.</span>
        <span className="xs">Al terminar, los relojes de rondas abiertas se recorren lo que duró y la automatización vuelve a correr.</span>
        <button className="btn p sm" disabled={pending} onClick={() => run(() => setMaintenance(false, null, null), { ok: "Mantenimiento terminado." })}>Terminar mantenimiento</button>
      </div>
    );
  }
  return (
    <div className="col" style={{ gap: 10 }}>
      <span className="xs">Muestra a todos una página de aviso y pausa rondas, plazos y confirmaciones automáticas. Úsalo para cambios de base de datos; los cambios de la web no lo necesitan.</span>
      <div className="fld"><label htmlFor="mmsg">Mensaje (opcional)</label>
        <input id="mmsg" className="inp" maxLength={160} value={msg} onChange={(e) => setMsg(e.target.value)} placeholder="Reta vuelve en unos minutos. Tus torneos y resultados están guardados." /></div>
      <span className="flabel">Duración estimada</span>
      <div className="row wrap" style={{ gap: 6 }}>
        {MINUTES.map((m) => <button key={m} type="button" className={`chip o${mins === m ? " on" : ""}`} aria-pressed={mins === m} onClick={() => setMins(m)}>{m < 60 ? `${m} min` : `${m / 60} h`}</button>)}
      </div>
      <button className="btn w sm" disabled={pending} onClick={() => run(() => setMaintenance(true, msg.trim() || null, mins), { ok: "Mantenimiento activado." })}>Activar mantenimiento</button>
    </div>
  );
}
