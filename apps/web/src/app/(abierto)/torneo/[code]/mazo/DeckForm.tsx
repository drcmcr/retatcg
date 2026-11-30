"use client";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { declareDeck } from "@/actions/player";
import { useAction } from "@/components/client";
import { Icon } from "@/components/Icon";
import { CaptureUpload } from "@/components/Upload";

/**
 * Lista cerrada de mazos: el jugador elige uno con un botón. Sin captura y aprobado al instante,
 * porque todos los mazos de la lista ya están permitidos.
 */
export function DeckPick({ tournamentId, round, list, rules, initialArchetype, code, fixed }: { tournamentId: string; round: number; list: string[]; rules: string[]; initialArchetype: string; code: string; fixed: boolean }) {
  const [archetype, setArchetype] = useState(list.includes(initialArchetype) ? initialArchetype : "");
  const [checks, setChecks] = useState<boolean[]>(() => rules.map(() => false));
  const { run, pending } = useAction();
  const router = useRouter();
  const ready = list.includes(archetype) && checks.every(Boolean);
  return (
    <div className="col" style={{ gap: 14 }}>
      <div role="radiogroup" aria-label="Tu mazo" className="col" style={{ gap: 8 }}>
        <span className="lbl">Elige tu mazo{fixed ? "" : ` para la ronda ${round}`}</span>
        {list.map((a) => {
          const on = archetype === a;
          return (
            <button key={a} type="button" role="radio" aria-checked={on} className={`btn ${on ? "p" : "g"}`} style={{ justifyContent: "space-between" }}
              onClick={() => setArchetype(a)}>
              <span>{a}</span>
              {on && <Icon name="check" size={18} weight={3} />}
            </button>
          );
        })}
      </div>
      {rules.length > 0 && (
        <div className="col">
          <span className="lbl">Revisa tu mazo</span>
          {rules.map((r, i) => (
            <label key={r} className="check">
              <input type="checkbox" checked={checks[i]} onChange={(e) => setChecks((c) => c.map((v, k) => (k === i ? e.target.checked : v)))} />
              <span className="cb">{checks[i] && <Icon name="check" size={16} weight={3} />}</span>
              <span>{r}</span>
            </label>
          ))}
        </div>
      )}
      <span className="hint"><Icon name="info" size={15} />Todos los mazos de la lista están aprobados: no subes captura ni esperas revisión.{fixed ? "" : " Puedes cambiarlo hasta que salga el emparejamiento."}</span>
      <button className="btn p" disabled={!ready || pending}
        onClick={() => run(() => declareDeck(tournamentId, round, archetype, null), { ok: `Mazo declarado: ${archetype}.`, then: () => router.push(`/torneo/${code}`) })}>
        {pending ? "Declarando…" : archetype ? `Usar ${archetype}` : "Elige un mazo"}
      </button>
    </div>
  );
}

export function DeckForm({ tournamentId, userId, round, rules, list = [], initialArchetype, code }: { tournamentId: string; userId: string; round: number; rules: string[]; list?: string[]; initialArchetype: string; code: string }) {
  const [archetype, setArchetype] = useState(initialArchetype);
  const [path, setPath] = useState<string | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [checks, setChecks] = useState<boolean[]>(() => [false, ...rules.map(() => false)]);
  const { run, pending } = useAction();
  const router = useRouter();
  const allChecked = checks.every(Boolean);
  // Si Android recarga la página al abrir la galería, no se pierde lo que ya llenó.
  const key = `reta:mazo:${tournamentId}:${round}`;
  useEffect(() => {
    try {
      const saved = JSON.parse(sessionStorage.getItem(key) ?? "null") as { archetype?: string; checks?: boolean[] } | null;
      // eslint-disable-next-line react-hooks/set-state-in-effect -- restaurar borrador al montar
      if (saved?.archetype) setArchetype(saved.archetype);
      if (saved?.checks?.length === checks.length) setChecks(saved.checks);
    } catch { /* nada */ }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- solo al montar
  }, [key]);
  useEffect(() => {
    try { sessionStorage.setItem(key, JSON.stringify({ archetype, checks })); } catch { /* nada */ }
  }, [key, archetype, checks]);
  const missing = [
    !path && "subir la captura",
    archetype.trim().length < 2 && (list.length ? "elegir tu mazo de la lista" : "escribir el arquetipo"),
    !allChecked && "marcar todas las casillas",
  ].filter(Boolean) as string[];
  return (
    <div className="col" style={{ gap: 14 }}>
      {list.length ? (
        <div className="fld">
          <label htmlFor="arq">Tu mazo (de la lista del torneo)</label>
          <select id="arq" className="inp" value={list.includes(archetype) ? archetype : ""} onChange={(e) => setArchetype(e.target.value)}>
            <option value="" disabled>Elige tu mazo</option>
            {list.map((a) => <option key={a} value={a}>{a}</option>)}
          </select>
          <span className="xs">Solo se permiten los {list.length} mazos de esta lista.</span>
        </div>
      ) : (
        <div className="fld">
          <label htmlFor="arq">Arquetipo</label>
          <input id="arq" className="inp" value={archetype} maxLength={40} onChange={(e) => setArchetype(e.target.value)} placeholder="Ej. Agua · Control" />
        </div>
      )}
      <div className="chk n6" style={{ padding: 12 }}>
        <div className="panel n4 col" style={{ alignItems: "center", gap: 8 }}>
          {preview ? <img src={preview} alt="Captura de tu mazo" style={{ maxWidth: "100%", maxHeight: 280 }} /> : <span className="sm">La captura debe mostrar las 20 cartas.</span>}
        </div>
      </div>
      <CaptureUpload tournamentId={tournamentId} userId={userId} label={preview ? "Cambiar captura" : "Subir captura del mazo"} onUploaded={(p, url) => { setPath(p); setPreview(url); }} />
      <div className="col">
        <span className="lbl">Revisa tu mazo</span>
        {["20 cartas, máximo 2 copias por nombre", ...rules].map((r, i) => (
          <label key={r} className="check">
            <input type="checkbox" checked={checks[i]} onChange={(e) => setChecks((c) => c.map((v, k) => (k === i ? e.target.checked : v)))} />
            <span className="cb">{checks[i] && <Icon name="check" size={16} weight={3} />}</span>
            <span>{r}</span>
          </label>
        ))}
      </div>
      <button className="btn p" disabled={!path || archetype.trim().length < 2 || (list.length > 0 && !list.includes(archetype)) || !allChecked || pending}
        onClick={() => run(() => declareDeck(tournamentId, round, archetype, path!), { ok: "Mazo enviado al staff.", then: () => { try { sessionStorage.removeItem(key); } catch { /* nada */ } router.push(`/torneo/${code}`); } })}>
        {pending ? "Enviando…" : "Enviar mazo"}
      </button>
      {missing.length > 0 && !pending && <span className="hint" role="status"><Icon name="info" size={15} />Para enviar falta: {missing.join(", ")}.</span>}
    </div>
  );
}
