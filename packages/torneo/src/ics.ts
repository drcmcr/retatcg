/**
 * Invitaciones de calendario (iCalendar, RFC 5545) para las partidas y torneos.
 * Mismo UID para el mismo evento: un cambio de hora sube SEQUENCE y el calendario actualiza el evento en vez de duplicarlo.
 * Sin datos de contacto del rival: solo nombres de usuario y el enlace a la mesa.
 */

export interface CalendarEvent {
  /** Identificador estable, p. ej. "mesa-<id>@retatcg". */
  uid: string;
  /** Sube con cada cambio de hora (0 la primera vez). */
  sequence: number;
  start: number;
  minutes: number;
  title: string;
  description: string;
  url: string;
  /** Alarmas, en minutos antes del inicio. */
  alarms?: readonly number[];
  /** Cancela el evento (se borra del calendario). */
  cancelled?: boolean;
}

export interface CalendarInvite {
  method: "REQUEST" | "PUBLISH" | "CANCEL";
  /** Para REQUEST/CANCEL: quien organiza y a quién va (el propio jugador). */
  organizer?: { name: string; email: string };
  attendee?: string;
  /** Marca de tiempo de creación (ms). */
  stamp: number;
}

const pad = (n: number) => String(n).padStart(2, "0");

/** Fecha UTC en formato básico: 20261220T020000Z. */
export function icsDate(ms: number): string {
  const d = new Date(ms);
  return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}Z`;
}

/** Escapa texto según RFC 5545 (barra, coma, punto y coma, saltos de línea). */
export function icsText(s: string): string {
  return s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
}

/** Corta líneas a 75 octetos con continuación (espacio al inicio), sin partir caracteres UTF-8. */
export function icsFold(line: string): string {
  const enc = new TextEncoder();
  if (enc.encode(line).length <= 75) return line;
  const out: string[] = [];
  let cur = "";
  let size = 0;
  for (const ch of line) {
    const n = enc.encode(ch).length;
    const limit = out.length === 0 ? 75 : 74;
    if (size + n > limit) {
      out.push(cur);
      cur = "";
      size = 0;
    }
    cur += ch;
    size += n;
  }
  out.push(cur);
  return out.map((l, i) => (i === 0 ? l : ` ${l}`)).join("\r\n");
}

export function buildCalendar(ev: CalendarEvent, inv: CalendarInvite): string {
  const cancel = inv.method === "CANCEL" || ev.cancelled;
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Reta//Torneos//ES",
    "CALSCALE:GREGORIAN",
    `METHOD:${inv.method}`,
    "BEGIN:VEVENT",
    `UID:${ev.uid}`,
    `SEQUENCE:${ev.sequence}`,
    `DTSTAMP:${icsDate(inv.stamp)}`,
    `DTSTART:${icsDate(ev.start)}`,
    `DTEND:${icsDate(ev.start + ev.minutes * 60_000)}`,
    `SUMMARY:${icsText(ev.title)}`,
    `DESCRIPTION:${icsText(`${ev.description}\n${ev.url}`)}`,
    `URL:${ev.url}`,
    `LOCATION:${icsText(ev.url)}`,
    `STATUS:${cancel ? "CANCELLED" : "CONFIRMED"}`,
    "TRANSP:OPAQUE",
  ];
  if (inv.organizer) lines.push(`ORGANIZER;CN=${icsText(inv.organizer.name)}:mailto:${inv.organizer.email}`);
  if (inv.attendee) lines.push(`ATTENDEE;ROLE=REQ-PARTICIPANT;PARTSTAT=NEEDS-ACTION;RSVP=FALSE:mailto:${inv.attendee}`);
  if (!cancel) {
    for (const m of ev.alarms ?? []) {
      lines.push("BEGIN:VALARM", "ACTION:DISPLAY", `DESCRIPTION:${icsText(ev.title)}`, `TRIGGER:-PT${m}M`, "END:VALARM");
    }
  }
  lines.push("END:VEVENT", "END:VCALENDAR");
  return lines.map(icsFold).join("\r\n") + "\r\n";
}

/** Enlace para agregar el evento en Google Calendar (sin cuenta de Reta). */
export function googleCalendarUrl(ev: Pick<CalendarEvent, "start" | "minutes" | "title" | "description" | "url">): string {
  const q = new URLSearchParams({
    action: "TEMPLATE",
    text: ev.title,
    dates: `${icsDate(ev.start)}/${icsDate(ev.start + ev.minutes * 60_000)}`,
    details: `${ev.description}\n${ev.url}`,
    ctz: "America/Mexico_City",
  });
  return `https://calendar.google.com/calendar/render?${q.toString()}`;
}

/** Evento de una partida: dura una hora (Bo1) o dos (Bo3), con alarmas 30 y 10 minutos antes. */
export function matchEvent(m: {
  id: string; sequence: number; start: number; bestOf: number; tournament: string; table: number; round: number;
  stage: "swiss" | "top"; rival: string; siteUrl: string;
}): CalendarEvent {
  const site = m.siteUrl.replace(/\/$/, "");
  const ronda = m.stage === "top" ? "Top cut" : `Ronda ${m.round}`;
  return {
    uid: `mesa-${m.id}@retatcg`,
    sequence: m.sequence,
    start: m.start,
    minutes: m.bestOf >= 3 ? 90 : 45,
    title: `Reta · ${m.tournament}: vs ${m.rival}`,
    description: `${ronda}, mesa ${m.table}. A la hora, entra a tu mesa y toca "Estoy en la mesa"; ahí está la contraseña de la partida.`,
    url: `${site}/mesa/${m.id}`,
    alarms: [30, 10],
  };
}
