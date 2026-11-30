// Movimiento de Reta: niveles por equipo y ayudas para animar sin gastar de más.
//
// Niveles (atributo data-motion en <html>, lo pone un script antes de pintar):
//   full  equipos capaces: transiciones, microinteracciones y celebraciones.
//   lite  gama baja o ahorro de datos: solo transiciones cortas de opacidad y desplazamiento; sin celebraciones.
//   off   "reducir movimiento" del sistema o de Ajustes: cambios instantáneos.
// Regla de oro: solo se anima transform y opacity (los mueve el chip gráfico; no recalculan la página).

export type MotionTier = "full" | "lite" | "off";
export const MOTION_KEY = "reta:motion";
/** Preferencia guardada en este teléfono: "auto" o un nivel fijo. */
export type MotionPref = "auto" | MotionTier;

/**
 * Script que corre en <head> antes de pintar. Mismo cálculo que tierFor(), en una sola línea.
 * Gama baja: memoria de 3 GB o menos (dato que dan los teléfonos Android) o ahorro de datos. No se usa el número
 * de núcleos: Safari en iPhone reporta pocos aunque el equipo sea potente. Una medición en vivo (MotionTier)
 * puede bajar a "lite" si el teléfono de verdad no sostiene los cuadros.
 */
export const MOTION_BOOT = `(function(){try{var d=document.documentElement,n=navigator,p=localStorage.getItem("${MOTION_KEY}")||"auto",r=matchMedia("(prefers-reduced-motion: reduce)").matches,m=n.deviceMemory,s=n.connection&&n.connection.saveData,a=sessionStorage.getItem("reta:motion-auto");d.dataset.motion=p!=="auto"?p:r?"off":(m&&m<=3)||s||a==="lite"?"lite":"full"}catch(e){document.documentElement.dataset.motion="lite"}})()`;

/** Cambia el nivel solo en esta pantalla (laboratorio); no guarda nada. */
export function setTierNow(t: string) { document.documentElement.dataset.motion = t; }

export function currentTier(): MotionTier {
  if (typeof document === "undefined") return "lite";
  const t = document.documentElement.dataset.motion;
  return t === "full" || t === "off" ? t : "lite";
}

/** Recalcula el nivel con la preferencia guardada y lo aplica. */
export function applyMotionPref(pref: MotionPref) {
  try { localStorage.setItem(MOTION_KEY, pref); } catch { /* sin almacenamiento: solo esta sesión */ }
  const d = document.documentElement;
  if (pref !== "auto") { d.dataset.motion = pref; return; }
  const n = navigator as Navigator & { deviceMemory?: number; connection?: { saveData?: boolean } };
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  let auto: string | null = null;
  try { auto = sessionStorage.getItem("reta:motion-auto"); } catch { /* nada */ }
  const low = (n.deviceMemory && n.deviceMemory <= 3) || n.connection?.saveData || auto === "lite";
  d.dataset.motion = reduce ? "off" : low ? "lite" : "full";
}

export function readMotionPref(): MotionPref {
  try {
    const v = localStorage.getItem(MOTION_KEY);
    return v === "full" || v === "lite" || v === "off" ? v : "auto";
  } catch { return "auto"; }
}

/** ¿Ya se mostró esta celebración en esta sesión? (los avisos en vivo refrescan la pantalla: no se repite). */
export function firstTime(key: string): boolean {
  try {
    const k = `reta:visto:${key}`;
    if (sessionStorage.getItem(k)) return false;
    sessionStorage.setItem(k, "1");
    return true;
  } catch { return true; }
}

/** Curva de salida rápida (la misma que --ease-out en CSS). */
export const easeOut = (t: number) => 1 - Math.pow(1 - t, 3);

// La primera pintura viene del servidor: animar algo que ya se leyó (p. ej. descifrar la contraseña) confunde.
// Las animaciones de "llegada" solo corren en navegaciones dentro de la app, después de la hidratación.
let hydrated = false;
export const markHydrated = () => { hydrated = true; };
export const isHydrated = () => hydrated;
