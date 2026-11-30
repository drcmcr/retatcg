"use client";
import { useState } from "react";
import { choosePrize, confirmPrize } from "@/actions/prizes";
import { useAction } from "@/components/client";
import { Icon } from "@/components/Icon";

type A = { id: number; mode: "none" | "lista" | "libre"; options: string[]; chosen: boolean; delivered: boolean; received: boolean; overdue: boolean; problem: boolean };

/** Lo que puede hacer el ganador: elegir, confirmar que lo recibió o avisar que no le llegó. */
export function PrizeActions({ award: a }: { award: A }) {
  const { run, pending } = useAction();
  const [pick, setPick] = useState("");
  const [free, setFree] = useState("");
  const choose = (c: string) => {
    if (!window.confirm(`¿Eliges “${c}”? Ya no se puede cambiar.`)) return;
    run(() => choosePrize(a.id, c), { ok: "Listo. Le avisamos al organizador." });
  };
  if (a.mode !== "none" && !a.chosen) {
    if (a.mode === "lista") {
      return (
        <div className="col" style={{ gap: 8 }} role="radiogroup" aria-label="Opciones de premio">
          {a.options.map((o) => (
            <button key={o} type="button" role="radio" aria-checked={pick === o} className={`btn ${pick === o ? "c" : "g"}`} onClick={() => setPick(o)}>
              {pick === o && <Icon name="check" size={18} />}{o}
            </button>
          ))}
          <button className="btn p" disabled={!pick || pending} onClick={() => choose(pick)}>{pending ? "Guardando…" : "Elegir este premio"}</button>
        </div>
      );
    }
    return (
      <div className="col" style={{ gap: 8 }}>
        <div className="fld"><label htmlFor={`free${a.id}`}>¿Qué carta quieres?</label>
          <input id={`free${a.id}`} className="inp" maxLength={60} value={free} onChange={(e) => setFree(e.target.value)} placeholder="Nombre de la carta" /></div>
        <span className="xs">Solo el nombre de la carta. No se permiten datos de contacto.</span>
        <button className="btn p" disabled={free.trim().length < 2 || pending} onClick={() => choose(free.trim())}>{pending ? "Guardando…" : "Elegir"}</button>
      </div>
    );
  }
  if (a.received) return null;
  return (
    <div className="col" style={{ gap: 8 }}>
      {a.delivered && <button className="btn p" disabled={pending} onClick={() => run(() => confirmPrize(a.id, true), { ok: "¡Gracias! Quedó registrado." })}><Icon name="check" size={20} />Sí, lo recibí</button>}
      {(a.delivered || a.overdue) && !a.problem && (
        <button className="btn d" disabled={pending}
          onClick={() => window.confirm("¿No te llegó? Se abre un caso y lo revisa el juez.") && run(() => confirmPrize(a.id, false), { ok: "Avisamos al juez." })}>
          <Icon name="flag" size={20} />No me llegó
        </button>
      )}
    </div>
  );
}
