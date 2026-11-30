"use client";
import Link from "@/components/Link";
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { useToast } from "@/components/client";
import { Icon } from "@/components/Icon";
import { Medal } from "@/components/Medal";
import { Burst, CountUp, Decode, FlipList, Reveal } from "@/components/Motion";
import { Identicon } from "@/components/Identicon";
import { fmtNum } from "@/lib/format";
import { currentTier, readMotionPref, setTierNow, type MotionTier } from "@/lib/motion";

/** Medidor de cuadros: promedio por segundo y cuadros lentos (más de 34 ms, es decir, se nota el tirón). */
function Meter({ reset }: { reset: number }) {
  const [fps, setFps] = useState(0);
  const [slow, setSlow] = useState(0);
  const slowRef = useRef(0);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- reinicia el contador al cambiar de nivel
  useEffect(() => { slowRef.current = 0; setSlow(0); }, [reset]);
  useEffect(() => {
    let raf = 0, last = performance.now(), frames = 0, windowStart = last;
    const tick = (t: number) => {
      const dt = t - last;
      last = t;
      frames++;
      if (dt > 34 && document.visibilityState === "visible") { slowRef.current++; }
      if (t - windowStart >= 1000) {
        setFps(Math.round((frames * 1000) / (t - windowStart)));
        setSlow(slowRef.current);
        frames = 0;
        windowStart = t;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);
  const tone = !fps ? "muted" : fps >= 55 ? "ok" : fps >= 40 ? "warn" : "err";
  return (
    <div className="row" style={{ gap: 8 }}>
      <div className="k n4 grow"><b className={tone}>{fps || "—"}</b><span>cuadros por segundo</span></div>
      <div className="k n4 grow"><b className={slow ? "warn" : "ok"}>{slow}</b><span>cuadros lentos</span></div>
    </div>
  );
}

function Demo({ title, note, children, onReplay }: { title: string; note: string; children?: ReactNode; onReplay?: () => void }) {
  return (
    <section className="box n4 col" style={{ gap: 10 }}>
      <div className="row between">
        <b className="t2" style={{ fontSize: 19 }}>{title}</b>
        {onReplay && <button className="btn s sm" onClick={onReplay}><Icon name="refresh" size={16} />Repetir</button>}
      </div>
      <span className="xs">{note}</span>
      {children}
    </section>
  );
}

const TIERS: [MotionTier | "auto", string][] = [["auto", "Automático"], ["full", "Completo"], ["lite", "Ligero"], ["off", "Sin movimiento"]];

export function Lab({ tab }: { tab: "abiertos" | "pasados" }) {
  const toast = useToast();
  const [tier, setTier] = useState<MotionTier | "auto">("auto");
  const [detected, setDetected] = useState<string>("");
  const [n, setN] = useState(0); // cambia la clave de todas las demos para repetirlas
  const [k, setK] = useState<Record<string, number>>({});
  const [sheet, setSheet] = useState(false);
  const [resetMeter, setResetMeter] = useState(0);
  const [table, setTable] = useState([["kairo_mx", 9], ["lunaverde", 9], ["tú", 6], ["zurdo.mx", 6], ["mictlan99", 3]] as [string, number][]);
  const [done, setDone] = useState(3);
  const autoTier = useRef<string>("");

  useEffect(() => {
    autoTier.current = document.documentElement.dataset.motion ?? "";
    const nav = navigator as Navigator & { deviceMemory?: number; connection?: { saveData?: boolean } };
    // eslint-disable-next-line react-hooks/set-state-in-effect -- datos del navegador: solo existen en el cliente
    setDetected(`Este teléfono: ${nav.deviceMemory ? `${nav.deviceMemory} GB de memoria · ` : ""}${nav.hardwareConcurrency ?? "?"} núcleos · nivel ${currentTier()} (${readMotionPref() === "auto" ? "automático" : "fijo en Ajustes"})`);
    // Al salir del laboratorio se regresa al nivel que tenía el teléfono.
    const original = autoTier.current;
    return () => setTierNow(original);
  }, []);

  const pick = (t: MotionTier | "auto") => {
    setTier(t);
    setTierNow(t === "auto" ? autoTier.current : t);
    setN((x) => x + 1);
    setResetMeter((x) => x + 1);
  };
  const again = (id: string) => setK((x) => ({ ...x, [id]: (x[id] ?? 0) + 1 }));
  const key = (id: string) => `${id}-${n}-${k[id] ?? 0}`;

  return (
    <main className="screen">
      <div className="tb"><h1>Laboratorio</h1></div>
      <p className="sm">Cada animación de Reta, para verla en tu teléfono. Prueba en uno de gama alta y en uno barato: el medidor debe quedarse cerca de 60 y sin cuadros lentos al repetir.</p>
      <div className="col" style={{ gap: 8 }}>
        <span className="lbl">Nivel de animación</span>
        <div className="seg" role="radiogroup" aria-label="Nivel de animación">
          {TIERS.map(([v, l]) => <button key={v} type="button" role="radio" aria-checked={tier === v} onClick={() => pick(v)}>{l}</button>)}
        </div>
        <span className="xs">{detected}</span>
      </div>
      <Meter reset={resetMeter} />
      <div className="row" style={{ gap: 8 }}>
        <button className="btn p" onClick={() => { setN((x) => x + 1); setResetMeter((x) => x + 1); }}><Icon name="play" size={18} />Repetir todo</button>
      </div>

      <Demo title="Botón principal" note="Se hunde en su sombra violeta al tocarlo. Mantén presionado para verlo.">
        <button className="btn p">Estoy en la mesa</button>
        <div className="row" style={{ gap: 8 }}>
          <button className="chip o">Chip</button>
          <button className="ib" aria-label="Botón de ícono"><Icon name="bell" /></button>
          <label className="check"><input type="checkbox" defaultChecked /><span className="cb"><Icon name="check" size={16} weight={3} /></span><span>Casilla</span></label>
        </div>
      </Demo>

      <Demo title="Hoja y aviso" note="La hoja sube desde abajo; el aviso cae desde arriba con un pequeño rebote.">
        <div className="row" style={{ gap: 8 }}>
          <button className="btn s" onClick={() => setSheet(true)}>Abrir hoja</button>
          <button className="btn s" onClick={() => toast({ tone: "ok", text: "Resultado confirmado." })}>Mostrar aviso</button>
        </div>
      </Demo>

      <Demo title="Llegas a tu mesa" note="El rival cae en pixeles y la contraseña se descifra. Solo pasa al entrar a una mesa nueva, no al refrescar." onReplay={() => again("mesa")}>
        <Reveal key={key("mesa")} onceKey={key("mesa")} className="box card n4 row">
          <Identicon seed="laboratorio-rival" size={44} />
          <div className="grow col" style={{ gap: 0 }}><b style={{ fontSize: 18 }}>kairo_mx</b><span className="xs">Cazador II · 2-1-0</span></div>
        </Reveal>
        <div className="chk n6" style={{ padding: 12 }}>
          <div className="panel n4 col" style={{ gap: 6 }}>
            <span className="lbl" style={{ fontSize: 16 }}>Contraseña de partida</span>
            <Decode key={key("mesa") + "p"} text="K7QM4ZTR" onceKey={key("mesa")} className="mono lime" style={{ fontSize: 30, fontWeight: 700, letterSpacing: ".04em" }} />
          </div>
        </div>
      </Demo>

      <Demo title="Ganaste la mesa" note="El marcador cae en pixeles y sale una ráfaga (solo en nivel completo)." onReplay={() => again("gane")}>
        <div key={key("gane")} style={{ position: "relative" }}>
          <Burst onceKey={key("gane")} at={{ left: "86%" }} />
          <div className="box card n4 row between edge-l">
            <div className="col" style={{ gap: 2 }}><b>Ganaste a kairo_mx</b><span className="xs">Mesa 4 · confirmado</span></div>
            <span className="px20 lime m-stamp" style={{ fontSize: 40 }}>2-1</span>
          </div>
        </div>
        <div key={key("gane") + "k"} className="row" style={{ gap: 8 }}>
          <div className="k n4 grow m-rise" style={{ "--i": 1 } as CSSProperties}><b>3.º</b><span>Lugar provisional</span></div>
          <div className="k n4 grow m-rise" style={{ "--i": 2 } as CSSProperties}><b className="lime">9</b><span>Puntos</span></div>
        </div>
      </Demo>

      <Demo title="Campeón" note="El lugar final cae en pixeles; el 1.º, 2.º y 3.º lugar llevan ráfaga." onReplay={() => again("campeon")}>
        <div key={key("campeon")} className="chk n6" style={{ padding: 12 }}>
          <div className="panel n4 col" style={{ alignItems: "center", textAlign: "center", gap: 6, padding: "22px 12px" }}>
            <span className="lbl">Interprimates Multiversos</span>
            <span className="px20 lime m-stamp" style={{ fontSize: 110, lineHeight: 0.85, position: "relative" }}>
              <Burst onceKey={key("campeon")} count={22} spread={170} />1<span style={{ fontFamily: "var(--f-ui)", fontSize: ".42em", fontWeight: 800, verticalAlign: ".95em" }}>.º</span>
            </span>
            <b className="t2 m-rise" style={{ "--i": 5 } as CSSProperties}>¡Campeón!</b>
            <span className="mono m-rise" style={{ fontSize: 22, "--i": 6 } as CSSProperties}>6-1-0</span>
          </div>
        </div>
      </Demo>

      <Demo title="Tus PR" note="El total cuenta hasta el nuevo valor y el desglose entra en orden." onReplay={() => again("pr")}>
        <div key={key("pr")} className="col" style={{ gap: 8 }}>
          <div className="row between" style={{ alignItems: "baseline" }}>
            <span className="mono muted">{fmtNum(1240)} →</span>
            <CountUp from={1240} to={1395} ms={900} format={fmtNum} onceKey={key("pr")} className="mono lime" style={{ fontSize: 40, fontWeight: 700 }} />
          </div>
          {[["Victorias × 6", "+90"], ["Derrotas × 1", "-5"], ["Bono por lugar", "+60"]].map(([l, v], i) => (
            <div key={l} className="row between m-rise sm" style={{ "--i": i + 1 } as CSSProperties}><span className="mono">{l}</span><b className="mono" style={{ color: "var(--ink)" }}>{v}</b></div>
          ))}
        </div>
      </Demo>

      <Demo title="La tabla se reacomoda" note="Cuando llega un resultado, quien sube o baja se desliza a su nuevo lugar. La barra de mesas listas crece sola.">
        <div className="row" style={{ gap: 8 }}>
          <button className="btn s sm" onClick={() => setTable((t) => {
            const next = t.map(([n, p]) => [n, n === "tú" ? p + 3 : p] as [string, number]);
            return next.sort((a, b) => b[1] - a[1]);
          })}>Ganas una mesa</button>
          <button className="btn s sm" onClick={() => setDone((d) => (d >= 8 ? 1 : d + 1))}>Otra mesa lista</button>
        </div>
        <div className="col" style={{ gap: 6 }}>
          <span className="xs">{done} de 8 mesas listas</span>
          <div className="bar" aria-hidden="true"><i style={{ transform: `scaleX(${done / 8})` }} /></div>
        </div>
        <FlipList>
          <table className="tbl">
            <thead><tr><th>#</th><th>Jugador</th><th className="r">Pts</th></tr></thead>
            <tbody>
              {table.map(([name, pts], i) => (
                <tr key={name} data-flip={name} className={name === "tú" ? "me" : ""}><td className="mono">{i + 1}</td><td style={{ fontWeight: 700 }}>{name}</td><td className="r mono">{pts}</td></tr>
              ))}
            </tbody>
          </table>
        </FlipList>
      </Demo>

      <Demo title="Medalla nueva" note="Un brillo en pixeles cruza la medalla dos veces." onReplay={() => again("medalla")}>
        <div key={key("medalla")} className="row" style={{ gap: 12 }}>
          <Medal code="astro" size={56} state="new" />
          <Medal code="ponzona" size={56} state="new" />
          <div className="col" style={{ gap: 0 }}><b className="px lime" style={{ fontSize: 20 }}>Medalla Astro</b><span className="xs">Desbloqueaste un título nuevo</span></div>
        </div>
      </Demo>

      <Demo title="Te toca jugar" note="El botón central de la barra tiene un anillo que se expande. En nivel ligero se queda quieto para no gastar batería.">
        <nav className="nav" aria-label="Ejemplo de barra" style={{ position: "static", transform: "none", width: "100%" }}>
          <a href="#" onClick={(e) => e.preventDefault()}><Icon name="home" size={24} /><span>Inicio</span></a>
          <a href="#" onClick={(e) => e.preventDefault()}><Icon name="trophy" size={24} /><span>Torneos</span></a>
          <a href="#" className="ctr pulse" onClick={(e) => e.preventDefault()}><b className="n4"><Icon name="play" size={26} weight={2.4} /></b><span>Mesa 4</span></a>
          <a href="#" onClick={(e) => e.preventDefault()}><Icon name="users" size={24} /><span>Comunidad</span></a>
          <a href="#" onClick={(e) => e.preventDefault()}><Icon name="user" size={24} /><span>Perfil</span></a>
        </nav>
      </Demo>

      <Demo title="Pestañas y tarjetas" note="Al cambiar de pestaña, el encabezado y las pestañas se quedan firmes y las tarjetas nuevas entran en cascada. Tócalas para desplegarlas.">
        <div className="seg" role="tablist" aria-label="Pestañas de ejemplo">
          <Link href="/laboratorio?pestana=abiertos" transitionTypes={["tab"]} scroll={false} aria-current={tab === "abiertos" ? "page" : undefined}>Abiertos</Link>
          <Link href="/laboratorio?pestana=pasados" transitionTypes={["tab"]} scroll={false} aria-current={tab === "pasados" ? "page" : undefined}>Pasados</Link>
        </div>
        <div className="chips">
          {["R1", "R2", "R3", "Final"].map((r, i) => <span key={r} className="chip o" aria-current={i === (tab === "pasados" ? 3 : 0) ? "page" : undefined}>{r}</span>)}
        </div>
        <div key={tab} className="list">
            {(tab === "abiertos" ? ["Copa Primates", "Liga Norte", "Reta del jueves"] : ["Copa Otoño", "Interprimates 1"]).map((n) => (
              <details key={n} className="box n4">
                <summary style={{ cursor: "pointer", fontWeight: 700 }}>{n}</summary>
                <p className="sm" style={{ marginTop: 8 }}>Suizo de 5 rondas al mejor de 3, top 4. Inscripción abierta hasta las 20:00.</p>
              </details>
            ))}
        </div>
      </Demo>

      <Demo title="Jalar para recargar" note="Con la app instalada en tu pantalla de inicio: arriba de cualquier pantalla, jala hacia abajo hasta que la ficha se ponga verde y suelta. En el navegador se usa el gesto del navegador." />

      <Demo title="Cambio de pantalla" note="La pantalla vieja se va rápido, la nueva llega con un fundido y sus tarjetas entran en cascada; el encabezado se queda firme. En navegadores viejos cambia sin animación.">
        <Link href="/laboratorio/pantalla" className="btn g">Ir a otra pantalla</Link>
      </Demo>

      {sheet && (
        <div className="sheet-back" onClick={(e) => { if (e.target === e.currentTarget) setSheet(false); }}>
          <div className="sheet" role="dialog" aria-modal="true" aria-label="Hoja de ejemplo">
            <div className="grab" />
            <b className="t2">Mensaje para kairo_mx</b>
            <div className="list">
              {["Ya estoy buscando partida", "Dame 2 minutos", "Buena partida"].map((t) => <button key={t} className="li n4" onClick={() => setSheet(false)}><Icon name="msg" size={20} /><span className="grow">{t}</span></button>)}
            </div>
            <button className="btn s" onClick={() => setSheet(false)}>Cerrar</button>
          </div>
        </div>
      )}
    </main>
  );
}
