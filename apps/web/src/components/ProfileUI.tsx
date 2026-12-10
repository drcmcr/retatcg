"use client";
// Piezas con estado del perfil: tarjeta que se despliega, paneles que se abren, números que ruedan y la hoja para compartir.
// Lo que se ve dentro llega ya armado desde el servidor; aquí solo se abre, se cierra y se anima.
import { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { createPortal } from "react-dom";
import Link from "@/components/Link";
import { Icon } from "@/components/Icon";
import { rankFoil } from "@/lib/foil-palette";
import { currentTier, firstTime, isHydrated } from "@/lib/motion";
import { ShareCard } from "@/app/(app)/perfil/compartir/ShareCard";

/** Abierto o cerrado, recordado en este teléfono. */
function usePersisted(key: string, initial: boolean): [boolean, (v: boolean) => void] {
  const [v, setV] = useState(initial);
  useLayoutEffect(() => {
    try {
      const s = localStorage.getItem(`reta:ui:${key}`);
      // eslint-disable-next-line react-hooks/set-state-in-effect -- lo guardado vive en el navegador; se lee antes de pintar
      if (s !== null) setV(s === "1");
    } catch { /* sin almacenamiento: se queda el valor inicial */ }
  }, [key]);
  const set = (n: boolean) => {
    setV(n);
    try { localStorage.setItem(`reta:ui:${key}`, n ? "1" : "0"); } catch { /* nada */ }
  };
  return [v, set];
}

/** Triángulo de despliegue (▼). Gira al abrir. */
export function Tri({ size = 24 }: { size?: number }) {
  return (
    <svg className="tri" width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" shapeRendering="crispEdges">
      <path d="M5 8h14l-7 9z" fill="currentColor" />
    </svg>
  );
}

/** Tarjeta de cazador del perfil: cerrada muestra lo principal; el ▼ o tocarla la despliega en la misma pantalla. */
export function ProfileCard({ finish, rank, season, editHref, username, summary, more, persist = "perfil:tarjeta" }: {
  finish: string; rank: string; season: number; editHref: string; username?: string; summary: ReactNode; more: ReactNode; persist?: string;
}) {
  const [open, setOpen] = usePersisted(persist, false);
  const [share, setShare] = useState(false);
  const id = useId();
  return (
    <div className="hcard n6 pcard foil-on" style={{ background: finish, ...rankFoil(rank) }}>
      <span className="fx fx-f" aria-hidden="true"><span className="fx-flow" /></span>
      <span className="fx fx-s" aria-hidden="true"><span className="fx-shine" /></span>
      <div className="hcard-in n6" data-open={open}>
        <div className="row" style={{ gap: 6 }}>
          <span className="lbl grow" style={{ fontSize: 16 }}>Tarjeta de cazador · T{season}</span>
          <Link href={editHref} className="ib n4" aria-label="Personalizar tarjeta"><Icon name="edit" size={20} /></Link>
          {username && <button type="button" className="ib n4" aria-label="Compartir tarjeta" onClick={() => setShare(true)}><Icon name="share" size={20} /></button>}
          <button type="button" className="tg n4" aria-expanded={open} aria-controls={id} aria-label={open ? "Contraer tarjeta" : "Ver tarjeta completa"} onClick={() => setOpen(!open)}><Tri /></button>
        </div>
        {/* Tocar la tarjeta también la abre o cierra (el botón ▼ es el control accesible). */}
        <div className="pc-sum" onClick={() => setOpen(!open)}>{summary}</div>
        <div className="open-b" id={id}><div inert={!open}><div className="pc-more">{more}</div></div></div>
      </div>
      {share && username && <ShareSheet username={username} onClose={() => setShare(false)} />}
    </div>
  );
}

/** Panel que se abre y se cierra (Próxima meta, Colección, Historial). Cerrado deja ver un resumen. */
export function Fold({ id, lead, title, sub, defaultOpen = false, children }: {
  id: string; lead: ReactNode; title: string; sub: string; defaultOpen?: boolean; children: ReactNode;
}) {
  const [open, setOpen] = usePersisted(`perfil:${id}`, defaultOpen);
  const bid = useId();
  return (
    <section className="fold n4" data-open={open} aria-label={title}>
      <button type="button" className="fold-h" aria-expanded={open} aria-controls={bid} onClick={() => setOpen(!open)}>
        <span className="lead n4" aria-hidden="true">{lead}</span>
        <span className="grow" style={{ minWidth: 0 }}><span className="ttl">{title}</span><span className="xs">{sub}</span></span>
        <span className="tg sm n4" aria-hidden="true"><Tri size={18} /></span>
      </button>
      <div className="open-b" id={bid}><div inert={!open}><div className="fold-in">{children}</div></div></div>
    </section>
  );
}

/**
 * Número que rueda dígito por dígito (como un contador mecánico). La primera vez en la sesión parte de ceros
 * (o de `from`); si el valor cambia en vivo, cada dígito se desliza al nuevo. En "off" no se mueve.
 */
export function Roll({ value, from, onceKey, className, style }: { value: string | number; from?: string | number; onceKey: string; className?: string; style?: CSSProperties }) {
  const target = String(value);
  const [shown, setShown] = useState(target);
  const [reset, setReset] = useState(false);
  const started = useRef(false);
  useLayoutEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- valor nuevo en vivo: cada dígito se desliza
    if (started.current) { setShown(target); return; }
    started.current = true;
    const tier = currentTier();
    if (tier === "off" || !isHydrated() || !firstTime(`roll:${onceKey}`)) return;
    const f = from !== undefined && String(from).length === target.length ? String(from) : target.replace(/\d/g, "0");
    if (f === target) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- arranca desde el valor inicial antes de pintar
    setReset(true); setShown(f);
    let r2 = 0;
    const r1 = requestAnimationFrame(() => { r2 = requestAnimationFrame(() => { setReset(false); setShown(target); }); });
    return () => { cancelAnimationFrame(r1); cancelAnimationFrame(r2); };
  }, [target, from, onceKey]);
  let k = 0;
  return (
    <span className={`roll${reset ? " reset" : ""}${className ? ` ${className}` : ""}`} style={style}>
      <span className="sr-only">{target}</span>
      <span aria-hidden="true" style={{ display: "contents" }}>
        {[...target].map((c, i) => {
          if (!/\d/.test(c)) return <span key={i} style={{ whiteSpace: "pre" }}>{c}</span>;
          const d = /\d/.test(shown[i] ?? "") ? Number(shown[i]) : Number(c);
          return (
            <span key={i} className="rl-d">
              <span className="rl-w">{c}</span>
              <span className="rl-s" style={{ transform: `translateY(${-d * 10}%)`, "--k": k++ } as CSSProperties}>
                {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => <span key={n}>{n}</span>)}
              </span>
            </span>
          );
        })}
      </span>
    </span>
  );
}

/**
 * Hoja que sube desde abajo, montada directo en <body>: así la pantalla de fondo puede encogerse un poco
 * (solo en "full", como en iOS). Cierra con Esc, tocando fuera o con el botón; al cerrar baja antes de quitarse.
 */
export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: (close: () => void) => ReactNode }) {
  const [out, setOut] = useState(false);
  const closeRef = useRef<HTMLButtonElement>(null);
  const tid = useId();
  const close = () => {
    if (currentTier() === "off") { onClose(); return; }
    setOut(true);
    window.setTimeout(onClose, 170);
  };
  useEffect(() => {
    const root = document.documentElement;
    // La pantalla se encoge hacia el centro de lo que estás viendo, no hacia el centro de toda la página.
    root.style.setProperty("--sheet-y", `${window.scrollY + window.innerHeight / 2}px`);
    const prev = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") close(); };
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("keydown", onKey); prev?.focus?.(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- solo al abrir
  }, []);
  return createPortal(
    <div className={`sheet-back portal${out ? " out" : ""}`} onClick={(e) => { if (e.target === e.currentTarget) close(); }}>
      <div className="sheet" role="dialog" aria-modal="true" aria-labelledby={tid}>
        <div className="row between">
          <h2 id={tid} className="px20" style={{ margin: 0, fontSize: 26 }}>{title}</h2>
          <button ref={closeRef} type="button" className="ib n4" aria-label="Cerrar" onClick={close}><Icon name="x" /></button>
        </div>
        {children(close)}
      </div>
    </div>,
    document.body,
  );
}

/** Hoja para compartir la tarjeta sin salir del perfil. */
export function ShareSheet({ username, onClose }: { username: string; onClose: () => void }) {
  return (
    <Sheet title="Compartir tarjeta" onClose={onClose}>
      {() => (
        <>
          <ShareCard username={username} />
          <p className="xs" style={{ margin: 0 }}>La imagen nunca lleva tu nombre en Pocket ni tu ID de amigo.</p>
        </>
      )}
    </Sheet>
  );
}
