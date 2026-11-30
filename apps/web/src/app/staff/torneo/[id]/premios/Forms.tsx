"use client";
import { useState } from "react";
import { choosePrize, setPrizeOptions } from "@/actions/prizes";
import { useAction } from "@/components/client";

/** Poner o cambiar las opciones de un premio que todavía no se elige (el ganador recibe aviso para elegir). */
export function OptionsForm({ award, current }: { award: number; current: string[] }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState(current.join("\n"));
  const { run, pending } = useAction();
  if (!open) return <button type="button" className="btn g sm" onClick={() => setOpen(true)}>{current.length ? "Cambiar opciones" : "Dar opciones a elegir"}</button>;
  const list = text.split("\n").map((x) => x.trim()).filter(Boolean);
  return (
    <div className="col" style={{ gap: 8 }}>
      <div className="fld"><label htmlFor={`op${award}`}>Opciones (de 2 a 12, una por línea)</label>
        <textarea id={`op${award}`} className="inp" rows={4} value={text} onChange={(e) => setText(e.target.value)} /></div>
      <div className="row" style={{ gap: 8 }}>
        <button className="btn p sm" disabled={list.length < 2 || pending} onClick={() => run(() => setPrizeOptions(award, list), { ok: "Le avisamos al ganador para que elija.", then: () => setOpen(false) })}>Guardar y avisar</button>
        <button type="button" className="btn g sm" onClick={() => setOpen(false)}>Cancelar</button>
      </div>
    </div>
  );
}

/** Pasadas 24 h sin elección (o invitado sin cuenta), el staff elige por el ganador. */
export function ChooseFor({ award, mode, options }: { award: number; mode: string; options: string[] }) {
  const [c, setC] = useState("");
  const { run, pending } = useAction();
  return (
    <div className="col" style={{ gap: 8 }}>
      <div className="fld"><label htmlFor={`cf${award}`}>Elegir por el ganador</label>
        {mode === "lista"
          ? <select id={`cf${award}`} className="inp" value={c} onChange={(e) => setC(e.target.value)}><option value="" disabled>Elige una opción</option>{options.map((o) => <option key={o} value={o}>{o}</option>)}</select>
          : <input id={`cf${award}`} className="inp" maxLength={60} value={c} onChange={(e) => setC(e.target.value)} placeholder="Nombre de la carta" />}
      </div>
      <button className="btn w sm" disabled={c.trim().length < 2 || pending} onClick={() => run(() => choosePrize(award, c.trim()), { ok: "Elegido. Le avisamos al ganador." })}>Elegir</button>
    </div>
  );
}
