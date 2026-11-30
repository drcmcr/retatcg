"use client";
// Jalar hacia abajo para recargar, solo con la app instalada (ahí el teléfono no trae botón de recargar).
// En el navegador normal se deja el gesto nativo. Mueve un solo elemento con transform: no gasta.
import { useEffect, useRef, useState } from "react";
import { Icon } from "@/components/Icon";

const THRESHOLD = 70; // px que hay que jalar para recargar
const MAX = 110;

function installed(): boolean {
  const nav = navigator as Navigator & { standalone?: boolean };
  return matchMedia("(display-mode: standalone)").matches || nav.standalone === true;
}

export function PullToRefresh() {
  const [on, setOn] = useState(false);
  const [busy, setBusy] = useState(false);
  const tile = useRef<HTMLDivElement>(null);
  const icon = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (!installed() || !("ontouchstart" in window)) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- solo existe en la app instalada (dato del navegador)
    setOn(true);
    let startY = 0;
    let pull = 0;
    let tracking = false;
    let raf = 0;
    const paint = () => {
      raf = 0;
      const el = tile.current;
      if (!el) return;
      el.style.transform = `translate(-50%, ${pull - 56}px)`;
      el.style.opacity = String(Math.min(1, pull / 40));
      if (icon.current) icon.current.style.transform = `rotate(${Math.round((pull / THRESHOLD) * 8) * 45}deg)`;
      el.dataset.ready = pull >= THRESHOLD ? "1" : "0";
    };
    const blocked = (t: EventTarget | null) =>
      !!document.querySelector(".sheet-back, .drawer") || (t instanceof Element && !!t.closest("input, textarea, select, [data-no-pull]"));
    const onStart = (e: TouchEvent) => {
      tracking = window.scrollY <= 0 && e.touches.length === 1 && !blocked(e.target);
      startY = e.touches[0]!.clientY;
      pull = 0;
    };
    const onMove = (e: TouchEvent) => {
      if (!tracking) return;
      const dy = e.touches[0]!.clientY - startY;
      if (dy <= 0 || window.scrollY > 0) { if (pull) { pull = 0; if (!raf) raf = requestAnimationFrame(paint); } return; }
      pull = Math.min(MAX, dy * 0.5); // resistencia: se siente como jalar una liga
      if (!raf) raf = requestAnimationFrame(paint);
    };
    const onEnd = () => {
      if (!tracking) return;
      tracking = false;
      const el = tile.current;
      if (pull >= THRESHOLD && el) {
        setBusy(true);
        el.style.transition = "transform var(--t-base) var(--ease-out)";
        el.style.transform = "translate(-50%, 16px)";
        // Recarga completa: trae datos nuevos y destraba cualquier pantalla. Lo pesado ya está guardado en el teléfono.
        window.setTimeout(() => window.location.reload(), 120);
        return;
      }
      pull = 0;
      if (el) {
        el.style.transition = "transform var(--t-base) var(--ease-out), opacity var(--t-base) linear";
        paint();
        window.setTimeout(() => { if (el) el.style.transition = ""; }, 260);
      }
    };
    document.addEventListener("touchstart", onStart, { passive: true });
    document.addEventListener("touchmove", onMove, { passive: true });
    document.addEventListener("touchend", onEnd, { passive: true });
    document.addEventListener("touchcancel", onEnd, { passive: true });
    return () => {
      document.removeEventListener("touchstart", onStart);
      document.removeEventListener("touchmove", onMove);
      document.removeEventListener("touchend", onEnd);
      document.removeEventListener("touchcancel", onEnd);
      cancelAnimationFrame(raf);
    };
  }, []);

  if (!on) return null;
  return (
    <div ref={tile} className={`ptr n4 ${busy ? "busy" : ""}`} aria-hidden={!busy}>
      <span ref={icon} className="ptr-ic"><Icon name="refresh" size={22} weight={2.6} /></span>
      <span className="sr-only" role="status">{busy ? "Recargando" : ""}</span>
    </div>
  );
}
