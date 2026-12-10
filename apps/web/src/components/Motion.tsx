"use client";
// Piezas de movimiento: nivel adaptativo, contraseña que se "descifra", números que cuentan y ráfaga pixel.
// Todo respeta data-motion (full / lite / off) y no repite celebraciones al refrescar en vivo.
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { startFoil } from "@/lib/foil";
import { currentTier, easeOut, firstTime, isHydrated, markHydrated, readMotionPref } from "@/lib/motion";

/**
 * Mide unos segundos de cuadros al abrir la app. Si el teléfono no sostiene ~25 cuadros por segundo,
 * baja a "lite" el resto de la sesión. Solo corre en "full" con la preferencia en automático.
 */
export function MotionTier() {
  useEffect(() => {
    // Va después de la página en el árbol: su efecto corre al final de la hidratación.
    markHydrated();
    const mq = matchMedia("(prefers-reduced-motion: reduce)");
    const onChange = () => { if (readMotionPref() === "auto") document.documentElement.dataset.motion = mq.matches ? "off" : "full"; };
    mq.addEventListener("change", onChange);
    // La tarjeta o medalla que tocas se vuelve el encabezado de la pantalla siguiente: solo ella lleva el nombre
    // de la transición (si lo llevaran todas las de la lista, el navegador tendría que fotografiar cada una).
    const onTap = (e: MouseEvent) => {
      if (currentTier() !== "full") return;
      const a = (e.target as Element | null)?.closest?.("a");
      const el = a?.querySelector<HTMLElement>("[data-vt]");
      if (!el) return;
      document.querySelectorAll<HTMLElement>("[data-vt-on]").forEach((x) => { x.style.viewTransitionName = ""; delete x.dataset.vtOn; });
      el.style.viewTransitionName = el.dataset.vt!;
      el.dataset.vtOn = "1";
      window.setTimeout(() => { el.style.viewTransitionName = ""; delete el.dataset.vtOn; }, 4000);
    };
    document.addEventListener("click", onTap, true);
    const stopFoil = startFoil();
    let raf = 0;
    let timer = 0;
    try {
      if (readMotionPref() === "auto" && currentTier() === "full" && !sessionStorage.getItem("reta:motion-auto")) {
        timer = window.setTimeout(() => {
          const deltas: number[] = [];
          let last = performance.now();
          const tick = (t: number) => {
            deltas.push(t - last);
            last = t;
            if (deltas.length < 40) { raf = requestAnimationFrame(tick); return; }
            deltas.sort((a, b) => a - b);
            const median = deltas[deltas.length >> 1]!;
            // Página oculta o en segundo plano: no se decide nada.
            if (document.visibilityState !== "visible") return;
            // Solo si de verdad se traba (menos de ~25 cuadros por segundo). Modo de bajo consumo o grabar la
            // pantalla bajan a 30 y eso no es motivo para quitar las animaciones.
            const tier = median > 40 ? "lite" : "full";
            sessionStorage.setItem("reta:motion-auto", tier);
            if (tier === "lite") document.documentElement.dataset.motion = "lite";
          };
          raf = requestAnimationFrame(tick);
        }, 1200);
      }
    } catch { /* sin almacenamiento: se queda el nivel inicial */ }
    return () => { mq.removeEventListener("change", onChange); document.removeEventListener("click", onTap, true); stopFoil(); cancelAnimationFrame(raf); clearTimeout(timer); };
  }, []);
  return null;
}

const GLYPHS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

/**
 * Texto que se descifra: cada carácter pasa por letras al azar y se fija de izquierda a derecha.
 * Para la contraseña de la mesa. Solo la primera vez que aparece ese valor en la sesión.
 */
export function Decode({ text, className, style, onceKey }: { text: string; className?: string; style?: CSSProperties; onceKey?: string }) {
  const [shown, setShown] = useState(text);
  useLayoutEffect(() => {
    const tier = currentTier();
    const fresh = onceKey ? firstTime(`decode:${onceKey}:${text}`) : true;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- el nivel y "ya se vio" viven en el navegador; corre antes de pintar
    if (tier === "off" || !fresh || !isHydrated()) { setShown(text); return; }
    const total = tier === "full" ? 560 : 300;
    const start = performance.now();
    let id = 0;
    const step = () => {
      const p = Math.min(1, (performance.now() - start) / total);
      const fixed = Math.floor(p * text.length);
      setShown(text.split("").map((ch, i) => (i < fixed || ch === " " ? ch : GLYPHS[(Math.random() * GLYPHS.length) | 0])).join(""));
      if (p < 1) id = window.setTimeout(step, 45); // ~22 cambios por segundo: se lee como "descifrando" y casi no gasta
      else setShown(text);
    };
    step();
    return () => clearTimeout(id);
  }, [text, onceKey]);
  return (
    <span className={className} style={style}>
      <span className="sr-only">{text}</span>
      <span aria-hidden="true">{shown}</span>
    </span>
  );
}

/** Número que cuenta de `from` a `to`. En "off" aparece directo. */
export function CountUp({ from, to, ms = 700, format = (n) => String(n), className, style, onceKey }: {
  from: number; to: number; ms?: number; format?: (n: number) => string; className?: string; style?: CSSProperties; onceKey?: string;
}) {
  const [v, setV] = useState(to);
  useLayoutEffect(() => {
    const tier = currentTier();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- mismo caso: decide antes de pintar
    if (tier === "off" || from === to || (onceKey && !firstTime(`count:${onceKey}`)) || !isHydrated()) { setV(to); return; }
    const total = tier === "full" ? ms : Math.min(ms, 350);
    const start = performance.now();
    let raf = 0;
    const tick = (t: number) => {
      const p = Math.min(1, (t - start) / total);
      setV(Math.round(from + (to - from) * easeOut(p)));
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    setV(from);
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [from, to, ms, onceKey]);
  return <span className={className} style={style}><span className="sr-only">{format(to)}</span><span aria-hidden="true">{format(v)}</span></span>;
}

/**
 * Ráfaga de cuadritos pixel (lima, cian y violeta aclarado: la ruta de las medallas).
 * Solo en "full" y una vez por clave. Es decorativa: no tapa ni recibe toques.
 */
export function Burst({ onceKey, count = 14, spread = 120, at }: { onceKey: string; count?: number; spread?: number; at?: CSSProperties }) {
  const [on, setOn] = useState(false);
  const ref = useRef(false);
  useEffect(() => {
    if (ref.current) return;
    ref.current = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- decide si celebrar según el navegador (nivel y sesión)
    if (currentTier() === "full" && firstTime(`burst:${onceKey}`)) setOn(true);
  }, [onceKey]);
  if (!on) return null;
  const colors = ["var(--lime)", "var(--cyan)", "var(--violet-soft)"];
  return (
    <span className="burst" style={at} aria-hidden="true" onAnimationEnd={(e) => { if (e.target === e.currentTarget.lastElementChild) setOn(false); }}>
      {Array.from({ length: count }, (_, i) => {
        const a = (i / count) * Math.PI * 2 + (i % 2) * 0.3;
        const d = spread * (0.6 + ((i * 37) % 10) / 25);
        const size = i % 3 === 0 ? 10 : 6;
        return <i key={i} style={{ "--dx": `${Math.cos(a) * d}px`, "--dy": `${Math.sin(a) * d}px`, width: size, height: size, background: colors[i % 3], animationDelay: `${(i % 4) * 30}ms` } as CSSProperties} />;
      })}
    </span>
  );
}

/** Aplica una clase de entrada solo la primera vez (para que el refresco en vivo no la repita). */
export function useOnce(key: string): boolean {
  const [first, setFirst] = useState(false);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- lee sessionStorage: solo en el cliente
  useEffect(() => { setFirst(firstTime(key)); }, [key]);
  return first;
}

/**
 * Entrada de marca (cae "en pixeles") para algo que llega mientras usas la app: la mesa nueva, un rival.
 * No corre en la primera carga desde el servidor (eso ya se vio) ni se repite en la sesión.
 */
export function Reveal({ onceKey, className = "", style, children }: { onceKey: string; className?: string; style?: CSSProperties; children: React.ReactNode }) {
  const [play, setPlay] = useState(false);
  useLayoutEffect(() => {
    const fresh = firstTime(`reveal:${onceKey}`);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- decide antes de pintar según el navegador
    setPlay(fresh && isHydrated() && currentTier() !== "off");
  }, [onceKey]);
  return <div className={`${className}${play ? " m-land" : ""}`} style={style}>{children}</div>;
}

/**
 * Lista que se reacomoda con movimiento (FLIP): cuando llega un resultado en vivo y alguien sube o baja
 * en la tabla, cada fila se desliza de su lugar viejo al nuevo en vez de saltar. Marca cada fila con data-flip.
 * Solo transform; no corre en "off" ni la primera vez.
 */
export function FlipList({ children, className, style }: { children: React.ReactNode; className?: string; style?: CSSProperties }) {
  const ref = useRef<HTMLDivElement>(null);
  const last = useRef<Map<string, number>>(new Map());
  useLayoutEffect(() => {
    const root = ref.current;
    if (!root) return;
    const items = [...root.querySelectorAll<HTMLElement>("[data-flip]")];
    // Posición relativa a la lista: si cambia algo arriba de la tabla no se mueve todo.
    const top = root.getBoundingClientRect().top;
    const now = new Map(items.map((el) => [el.dataset.flip!, el.getBoundingClientRect().top - top]));
    const prev = last.current;
    last.current = now;
    if (!prev.size || currentTier() === "off") return;
    const lite = currentTier() === "lite";
    for (const el of items) {
      const before = prev.get(el.dataset.flip!);
      const after = now.get(el.dataset.flip!)!;
      if (before === undefined || Math.abs(before - after) < 2) continue;
      el.animate([{ transform: `translateY(${before - after}px)` }, { transform: "translateY(0)" }], {
        duration: lite ? 220 : 420, easing: "cubic-bezier(.2,.8,.2,1)",
      });
    }
  });
  return <div ref={ref} className={className} style={style}>{children}</div>;
}
