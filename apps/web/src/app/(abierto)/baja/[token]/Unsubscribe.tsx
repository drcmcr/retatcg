"use client";
import Link from "@/components/Link";
import { useState, useTransition } from "react";
import { Icon } from "@/components/Icon";
import { confirmUnsubscribe } from "./actions";

/** Se confirma con un botón: los revisores de correo abren los enlaces solos y no deben dar de baja a nadie. */
export function Unsubscribe({ token }: { token: string }) {
  const [state, setState] = useState<"ask" | "done" | "error">("ask");
  const [err, setErr] = useState("");
  const [pending, start] = useTransition();
  if (state === "done") {
    return (
      <div className="col" style={{ gap: 14 }}>
        <p className="row ok" style={{ gap: 8, fontWeight: 700 }}><Icon name="check" size={20} />Listo: ya no te mandaremos correos de torneos.</p>
        <p className="sm">Seguirás recibiendo lo de tu cuenta y de los torneos en los que estés inscrito (por ejemplo, el recordatorio de tu mazo). Si cambias de opinión, actívalos en Perfil → Ajustes → Correos de torneos.</p>
        <Link className="btn g" href="/torneos">Ver torneos</Link>
      </div>
    );
  }
  return (
    <div className="col" style={{ gap: 14 }}>
      <p>Dejarás de recibir el boletín semanal y los avisos de &quot;hoy hay torneo&quot;.</p>
      <p className="sm">Lo de tu cuenta y de los torneos en los que estés inscrito te sigue llegando.</p>
      {state === "error" && <p className="row err" role="alert" style={{ gap: 8 }}><Icon name="warn" size={18} />{err}</p>}
      <button className="btn p" disabled={pending} onClick={() => start(async () => {
        const r = await confirmUnsubscribe(token);
        if (r.ok) setState("done"); else { setErr(r.error ?? "Algo falló."); setState("error"); }
      })}>{pending ? "Un momento…" : "Dejar de recibir correos de torneos"}</button>
      <Link className="btn g" href="/">Cancelar</Link>
    </div>
  );
}
