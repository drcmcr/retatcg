// Foil que se mueve: medallas y marcos de la tarjeta brillan distinto según cómo inclinas el teléfono,
// cómo te desplazas o por dónde pasas el dedo. Ligero a propósito:
// - Solo mueve una capa con transform (la mueve el chip gráfico; no recalcula la página).
// - Las variables se escriben solo en los elementos con foil que están en pantalla, no en <html>
//   (cambiar una variable en <html> obliga a recalcular estilos de toda la página en cada cuadro).
// - Un solo requestAnimationFrame por cuadro, aunque lleguen muchos eventos.
// - En "lite" y "off" el foil se queda quieto (se ve, pero no gasta).
import { currentTier } from "@/lib/motion";

const clamp = (v: number) => Math.max(-1, Math.min(1, v));

export function startFoil(): () => void {
  if (currentTier() !== "full" || typeof IntersectionObserver === "undefined") return () => {};
  const visible = new Set<HTMLElement | SVGElement>();
  const io = new IntersectionObserver((entries) => {
    for (const e of entries) {
      const el = e.target as HTMLElement;
      // Solo gira lo que está en pantalla: fuera de ella no gasta.
      if (e.isIntersecting) { visible.add(el); el.classList.add("foil-live"); } else { visible.delete(el); el.classList.remove("foil-live"); }
    }
  });
  const seen = new WeakSet<Element>();
  const watch = () => document.querySelectorAll<HTMLElement>(".foil-on").forEach((el) => { if (!seen.has(el)) { seen.add(el); io.observe(el); } });
  let watchRaf = 0;
  const mo = new MutationObserver(() => { if (!watchRaf) watchRaf = requestAnimationFrame(() => { watchRaf = 0; watch(); }); });
  watch();
  mo.observe(document.body, { childList: true, subtree: true });

  let tx = 0, ty = 0, raf = 0;
  let touched: HTMLElement | SVGElement | null = null;
  const apply = () => {
    raf = 0;
    // El desplazamiento también mueve el brillo, suave y en curva (no en línea recta).
    const s = window.scrollY / 520;
    const fx = clamp(tx + Math.sin(s) * 0.55), fy = clamp(ty + Math.cos(s * 0.8) * 0.4);
    for (const el of visible) {
      if (el === touched) continue;
      el.style.setProperty("--fx", fx.toFixed(3));
      el.style.setProperty("--fy", fy.toFixed(3));
    }
  };
  const req = () => { if (!raf) raf = requestAnimationFrame(apply); };

  // Inclinación del teléfono. En iPhone hay que pedir permiso: se pide al tocar algo con foil.
  const onTilt = (e: DeviceOrientationEvent) => {
    if (e.gamma == null || e.beta == null) return;
    tx = clamp(e.gamma / 25);
    ty = clamp((e.beta - 45) / 25);
    req();
  };
  type DOE = typeof DeviceOrientationEvent & { requestPermission?: () => Promise<string> };
  const DO = (typeof DeviceOrientationEvent !== "undefined" ? DeviceOrientationEvent : null) as DOE | null;
  let tilting = false;
  const listenTilt = () => { if (!tilting) { tilting = true; window.addEventListener("deviceorientation", onTilt, { passive: true }); } };
  if (DO && !DO.requestPermission) listenTilt();
  let asked = false;

  // Pasar el dedo (o el cursor) sobre la medalla o la tarjeta: el brillo sigue al dedo.
  const onMove = (e: PointerEvent) => {
    const el = (e.target as Element | null)?.closest?.(".foil-on") as HTMLElement | null;
    if (!el) { if (touched) { touched = null; req(); } return; }
    const r = el.getBoundingClientRect();
    touched = el;
    el.style.setProperty("--fx", clamp(((e.clientX - r.left) / r.width) * 2 - 1).toFixed(3));
    el.style.setProperty("--fy", clamp(((e.clientY - r.top) / r.height) * 2 - 1).toFixed(3));
  };
  const onDown = (e: PointerEvent) => {
    if (!asked && DO?.requestPermission && (e.target as Element | null)?.closest?.(".foil-on")) {
      asked = true;
      DO.requestPermission().then((r) => { if (r === "granted") listenTilt(); }).catch(() => { /* sin permiso: queda el dedo y el desplazamiento */ });
    }
    onMove(e);
  };
  const onUp = () => { touched = null; req(); };

  window.addEventListener("scroll", req, { passive: true });
  document.addEventListener("pointermove", onMove, { passive: true });
  document.addEventListener("pointerdown", onDown, { passive: true });
  document.addEventListener("pointerup", onUp, { passive: true });
  document.addEventListener("pointercancel", onUp, { passive: true });
  req();
  return () => {
    io.disconnect(); mo.disconnect(); cancelAnimationFrame(raf); cancelAnimationFrame(watchRaf);
    window.removeEventListener("scroll", req);
    window.removeEventListener("deviceorientation", onTilt);
    document.removeEventListener("pointermove", onMove);
    document.removeEventListener("pointerdown", onDown);
    document.removeEventListener("pointerup", onUp);
    document.removeEventListener("pointercancel", onUp);
  };
}
