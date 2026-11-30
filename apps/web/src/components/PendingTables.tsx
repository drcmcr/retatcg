import { Icon } from "@/components/Icon";
import { Status } from "@/components/ui";

type M = { id: string; table_no: number; status: string; a: string; b: string | null };

const ST: Record<string, { tone: "ok" | "warn" | "err" | "cyan" | "muted"; icon: "clock" | "warn" | "flag" | "cal"; label: string }> = {
  pending: { tone: "muted", icon: "clock", label: "Sin empezar" },
  playing: { tone: "cyan", icon: "clock", label: "Sin reporte" },
  reported: { tone: "warn", icon: "warn", label: "Falta confirmar" },
  disputed: { tone: "err", icon: "flag", label: "Con el juez" },
  scheduled: { tone: "cyan", icon: "cal", label: "Agendada" },
};

/** Qué mesas faltan en la ronda en curso, con nombre y estado, para que se vea quién detiene la ronda. */
export function PendingTables({ round, matches, name, pace, auto = true }: { round: number; matches: M[]; name: (id: string | null) => string; pace: string; auto?: boolean }) {
  const tables = matches.filter((m) => m.b !== null);
  const left = tables.filter((m) => m.status !== "confirmed").sort((x, y) => x.table_no - y.table_no);
  const done = tables.length - left.length;
  if (!left.length) {
    return (
      <div className="box n4 col m-land" role="status" style={{ gap: 6, boxShadow: "inset 0 0 0 2px var(--ok)" }}>
        <Status tone="ok" icon="check">Ronda {round}: todas las mesas terminaron</Status>
        <span className="sm">{pace === "ventana" || auto ? "La siguiente ronda sale sola en un momento. Te avisamos y te llevamos a tu mesa." : "El organizador abre la siguiente ronda en un momento. Te avisamos."}</span>
      </div>
    );
  }
  const unreported = left.some((m) => m.status === "playing" || m.status === "pending");
  return (
    <div className="box n4 col" role="status" style={{ gap: 10, boxShadow: "inset 0 0 0 2px var(--warn)" }}>
      <div className="row" style={{ gap: 8 }}>
        <Icon name="clock" size={22} />
        <b style={{ fontSize: 18 }}>Ronda {round}: {left.length === 1 ? "falta 1 mesa" : `faltan ${left.length} mesas`}</b>
        <span className="xs grow" style={{ textAlign: "right" }}>{done} de {tables.length} listas</span>
      </div>
      <div className="bar" aria-hidden="true"><i style={{ transform: `scaleX(${tables.length ? done / tables.length : 0})` }} /></div>
      <ul className="col" style={{ gap: 8, listStyle: "none", margin: 0, padding: 0 }}>
        {left.map((m) => {
          const s = ST[m.status] ?? ST.pending!;
          return (
            <li key={m.id} className="row between" style={{ gap: 10, flexWrap: "wrap" }}>
              <span style={{ minWidth: 0 }}><b>Mesa {m.table_no}</b> · {name(m.a)} vs {name(m.b)}</span>
              <Status tone={s.tone} icon={s.icon}>{s.label}</Status>
            </li>
          );
        })}
      </ul>
      {unreported && <span className="sm">¿Ya terminaron? Repórtenlo en su mesa: uno reporta el resultado y el otro lo confirma.</span>}
    </div>
  );
}
