// Bloques de una hora en hora del centro de México para marcar disponibilidad del torneo.
import { MX_OFFSET_MINUTES } from "@reta/torneo";

const HOUR = 3_600_000;
const DAY = 86_400_000;
/** Horas que se ofrecen cada día (hora local): de 8:00 a 23:00. */
export const DAY_HOURS = Array.from({ length: 16 }, (_, i) => 8 + i);

/** Inicio (ms) de la hora `h` local del día local que contiene `ms`. */
export function localHour(ms: number, h: number): number {
  const off = MX_OFFSET_MINUTES * 60_000;
  const day = Math.floor((ms + off) / DAY) * DAY;
  return day + h * HOUR - off;
}

export type HourDay = { key: string; label: string; slots: { at: number; hour: number }[] };

/** Días del torneo con sus bloques disponibles entre `from` y `to` (cada bloque debe terminar antes de `to`). */
export function hourDays(from: number, to: number): HourDay[] {
  const out: HourDay[] = [];
  const fmt = new Intl.DateTimeFormat("es-MX", { weekday: "short", day: "numeric", month: "short", timeZone: "America/Mexico_City" });
  for (let d = localHour(from, 0); d < to; d += DAY) {
    const slots = DAY_HOURS.map((h) => ({ at: localHour(d, h), hour: h })).filter((s) => s.at >= from && s.at + HOUR <= to);
    if (slots.length) out.push({ key: String(d), label: fmt.format(new Date(d + 12 * HOUR)).replace(/\./g, ""), slots });
  }
  return out;
}
