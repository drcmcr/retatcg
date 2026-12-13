// Generado desde packages/torneo/src/ics.ts con npm run build:ics. No editar a mano.

// src/ics.ts
var pad = (n) => String(n).padStart(2, "0");
function icsDate(ms) {
  const d = new Date(ms);
  return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}Z`;
}
function icsText(s) {
  return s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
}
function icsFold(line) {
  const enc = new TextEncoder();
  if (enc.encode(line).length <= 75) return line;
  const out = [];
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
  return out.map((l, i) => i === 0 ? l : ` ${l}`).join("\r\n");
}
function buildCalendar(ev, inv) {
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
    `DTEND:${icsDate(ev.start + ev.minutes * 6e4)}`,
    `SUMMARY:${icsText(ev.title)}`,
    `DESCRIPTION:${icsText(`${ev.description}
${ev.url}`)}`,
    `URL:${ev.url}`,
    `LOCATION:${icsText(ev.url)}`,
    `STATUS:${cancel ? "CANCELLED" : "CONFIRMED"}`,
    "TRANSP:OPAQUE"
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
function googleCalendarUrl(ev) {
  const q = new URLSearchParams({
    action: "TEMPLATE",
    text: ev.title,
    dates: `${icsDate(ev.start)}/${icsDate(ev.start + ev.minutes * 6e4)}`,
    details: `${ev.description}
${ev.url}`,
    ctz: "America/Mexico_City"
  });
  return `https://calendar.google.com/calendar/render?${q.toString()}`;
}
function matchEvent(m) {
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
    alarms: [30, 10]
  };
}
export {
  buildCalendar,
  googleCalendarUrl,
  icsDate,
  icsFold,
  icsText,
  matchEvent
};
