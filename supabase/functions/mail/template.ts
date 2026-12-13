// Reta · plantilla del correo de bienvenida (HTML para clientes de correo + texto plano).
// Sin dependencias: corre en la función "mail" (Deno) y en las pruebas (Node).
// Reglas de correo: tablas, estilos en línea, logo en PNG con fondo horneado, legible sin imágenes.

export type MailTournament = {
  name: string;
  code: string;
  startsAt: string; // ISO
  checkinMinutes: number;
  pace: string; // en_vivo | jornadas | ventana
  status: string; // registered | checked_in | waitlist
};

export type WelcomeInput = { username: string; siteUrl: string; tournaments: MailTournament[] };
export type Mail = { subject: string; preheader: string; html: string; text: string };

const C = {
  bg: "#0E0E12", card: "#1A1A22", inner: "#121218", ink: "#F4F4F5", white: "#FFFFFF",
  ink2: "#B4B4BE", ink3: "#D6D6DD", lime: "#AAFF01", cyan: "#01EEFE", line: "#3A3A44",
};
const FONT = "'Bricolage Grotesque','Helvetica Neue',Helvetica,Arial,sans-serif";
const MONO = "'JetBrains Mono',Menlo,Consolas,monospace";
const TZ = "America/Mexico_City";

export function esc(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

function when(iso: string): { day: string; time: string } {
  const d = new Date(iso);
  const day = new Intl.DateTimeFormat("es-MX", { timeZone: TZ, weekday: "long", day: "numeric", month: "long" }).format(d);
  const time = new Intl.DateTimeFormat("es-MX", { timeZone: TZ, hour: "2-digit", minute: "2-digit", hour12: false }).format(d);
  return { day: day.charAt(0).toUpperCase() + day.slice(1), time };
}

function minus(iso: string, minutes: number): string {
  return new Intl.DateTimeFormat("es-MX", { timeZone: TZ, hour: "2-digit", minute: "2-digit", hour12: false })
    .format(new Date(Date.parse(iso) - minutes * 60_000));
}

function tournamentLines(t: MailTournament): string[] {
  const w = when(t.startsAt);
  const lines = [`${w.day} · ${w.time} (hora del centro de México)`];
  if (t.pace === "ventana") lines.push("Torneo por ventana: cada ronda tiene un plazo para jugarse.");
  else lines.push(`Check-in desde las ${minus(t.startsAt, t.checkinMinutes)}; hazlo antes de las ${w.time}. Si no haces check-in, pierdes tu lugar.`);
  if (t.status === "waitlist") lines.push("Estás en lista de espera: si se libera un lugar, te avisamos.");
  return lines;
}

// ───────── Piezas HTML ─────────

const p = (html: string, color = C.ink3, size = 16, extra = "") =>
  `<p style="margin:0 0 14px 0;font-family:${FONT};font-size:${size}px;line-height:1.55;color:${color};${extra}">${html}</p>`;

const label = (text: string, color = C.lime) =>
  `<p style="margin:0 0 8px 0;font-family:${FONT};font-size:13px;line-height:1.2;font-weight:700;letter-spacing:1.5px;text-transform:uppercase;color:${color};">${esc(text)}</p>`;

const h2 = (text: string) =>
  `<h2 style="margin:0 0 12px 0;font-family:${FONT};font-size:22px;line-height:1.25;font-weight:800;color:${C.white};">${esc(text)}</h2>`;

function button(href: string, text: string, kind: "primary" | "secondary" = "primary"): string {
  const bg = kind === "primary" ? C.lime : C.inner;
  const fg = kind === "primary" ? C.bg : C.ink;
  const border = kind === "primary" ? C.lime : "#6E6E7A";
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:6px 0 4px 0;"><tr>
<td style="background:${bg};border:2px solid ${border};">
<a href="${esc(href)}" style="display:inline-block;padding:13px 22px;font-family:${FONT};font-size:16px;font-weight:800;line-height:1.2;color:${fg};text-decoration:none;">${esc(text)}</a>
</td></tr></table>`;
}

function steps(items: string[]): string {
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%">${items.map((s, i) => `<tr>
<td valign="top" width="34" style="padding:0 0 10px 0;"><span style="display:inline-block;width:24px;height:24px;line-height:24px;text-align:center;background:${C.lime};color:${C.bg};font-family:${MONO};font-size:13px;font-weight:700;">${i + 1}</span></td>
<td valign="top" style="padding:2px 0 10px 0;font-family:${FONT};font-size:15px;line-height:1.5;color:${C.ink3};">${s}</td>
</tr>`).join("")}</table>`;
}

const card = (inner: string, bg = C.card) =>
  `<tr><td style="padding:0 0 16px 0;"><table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="background:${bg};"><tr><td style="padding:24px 24px 14px 24px;">${inner}</td></tr></table></td></tr>`;

const b = (s: string) => `<b style="color:${C.white};">${s}</b>`;

/** Estructura común: preencabezado, logo, contenido y pie. */
function shell(site: string, subject: string, preheader: string, inner: string, footer: string): string {
  return `<!DOCTYPE html>
<html lang="es-MX" xmlns="http://www.w3.org/1999/xhtml">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="dark light">
<meta name="supported-color-schemes" content="dark light">
<title>${esc(subject)}</title>
<link href="https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,400;12..96,700;12..96,800&amp;family=JetBrains+Mono:wght@700&amp;display=swap" rel="stylesheet">
<style>
:root{color-scheme:dark light;supported-color-schemes:dark light;}
body{margin:0;padding:0;background:${C.bg};}
a{color:${C.lime};}
@media (max-width:620px){.wrap{width:100%!important;}.pad{padding-left:16px!important;padding-right:16px!important;}}
</style>
</head>
<body style="margin:0;padding:0;background:${C.bg};">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:${C.bg};font-size:1px;line-height:1px;">${esc(preheader)}&#8199;&#65279;&#847;&#8199;&#65279;&#847;&#8199;&#65279;&#847;</div>
<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="background:${C.bg};"><tr><td align="center" class="pad" style="padding:28px 20px 36px 20px;">
<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="600" class="wrap" style="width:600px;max-width:600px;">

<tr><td style="padding:0 0 24px 0;"><a href="${esc(site)}" style="text-decoration:none;"><img src="${esc(site)}/email/reta-logo.png" width="180" height="51" alt="Reta" style="display:block;border:0;width:180px;height:51px;color:${C.white};font-family:${FONT};font-size:28px;font-weight:800;background:${C.bg};"></a></td></tr>

${inner}

<tr><td style="padding:8px 4px 0 4px;">
${footer}
${p(`Reta es una app independiente, sin afiliación con The Pokémon Company ni Nintendo.`, C.ink2, 13)}
</td></tr>

</table>
</td></tr></table>
</body>
</html>`;
}

const FOOT_ACCOUNT = (extra = "") => p(`Recibes este correo porque creaste una cuenta en Reta con esta dirección${extra}. Solo te escribimos sobre tu cuenta y tus torneos. Si no fuiste tú, responde a este correo.`, C.ink2, 13);
const FOOT_TOURNAMENT = () => p(`Recibes este correo porque estás inscrito en un torneo de Reta. Si ya no puedes ir, entra al torneo y toca <b style="color:${C.white};">Ya no puedo ir</b> para liberar tu lugar.`, C.ink2, 13);
const footNews = (unsub: string) => p(`Recibes este correo porque tienes cuenta en Reta y los avisos de torneos por correo activados. <a href="${esc(unsub)}" style="color:${C.lime};">Dejar de recibir estos correos</a> · también puedes cambiarlo en Perfil → Ajustes.`, C.ink2, 13);

/** Pasos para activar avisos en iPhone y Android (se repiten en varios correos). */
function pushSteps(site: string): string {
  const iphone = steps([
    `Abre ${b("retatcg.vercel.app")} en ${b("Safari")}.`,
    `Toca ${b("Compartir")} (el cuadro con la flecha hacia arriba) y elige ${b("Agregar a inicio")}.`,
    `Abre Reta desde el ícono nuevo en tu pantalla de inicio.`,
    `Ve a ${b("Perfil → Ajustes → Avisos en este teléfono")} y toca ${b("Permitir")}.`,
  ]);
  const android = steps([
    `Abre ${b("retatcg.vercel.app")} en ${b("Chrome")}.`,
    `Ve a ${b("Perfil → Ajustes → Avisos en este teléfono")} y toca ${b("Permitir")}.`,
    `Opcional: en el menú ⋮ de Chrome elige ${b("Instalar app")} para tenerla como app.`,
  ]);
  return `<p style="margin:10px 0 10px 0;font-family:${FONT};font-size:17px;font-weight:800;color:${C.white};">iPhone</p>` + iphone +
    p(`En iPhone los avisos solo funcionan desde la app instalada en tu pantalla de inicio, no desde Safari.`, C.ink2, 14) +
    `<p style="margin:14px 0 10px 0;font-family:${FONT};font-size:17px;font-weight:800;color:${C.white};">Android</p>` + android +
    p(`Revisa que diga ${b("Activados")} y que ${b("Avisos de torneo")} esté encendido.`, C.ink2, 14) +
    button(`${site}/ajustes`, "Abrir Ajustes en Reta");
}

export function welcomeMail(input: WelcomeInput): Mail {
  const site = input.siteUrl.replace(/\/$/, "");
  const user = esc(input.username);
  const subject = `Te damos la bienvenida a Reta, ${input.username}`;
  const preheader = "Activa los avisos para que te llegue el check-in y tu mesa, y aprende a usar la app.";
  const ts = input.tournaments.slice(0, 3);

  const tournamentsHtml = ts.length
    ? card(
      label(ts.length > 1 ? "Tus próximos torneos" : "Tu próximo torneo", C.cyan) +
      ts.map((t, i) => `${i ? `<div style="height:1px;background:${C.line};margin:6px 0 16px 0;line-height:1px;font-size:1px;">&nbsp;</div>` : ""}${h2(t.name)}${tournamentLines(t).map((l) => p(esc(l), C.ink3, 15, "margin-bottom:6px;")).join("")}
<p style="margin:4px 0 10px 0;font-family:${MONO};font-size:14px;color:${C.ink2};">Código: <b style="color:${C.lime};">${esc(t.code)}</b></p>${button(`${site}/torneo/${encodeURIComponent(t.code)}`, "Ver torneo", "secondary")}`).join("") +
      `<div style="height:8px;line-height:8px;font-size:8px;">&nbsp;</div>`)
    : "";

  const html = shell(site, subject, preheader, `${card(label("Bienvenida") +
  `<h1 style="margin:0 0 14px 0;font-family:${FONT};font-size:32px;line-height:1.1;font-weight:800;color:${C.white};">Ya tienes cuenta en Reta, ${user}</h1>` +
  p("Reta organiza tus torneos de TCG Pocket: arma los emparejamientos, te da la contraseña de cada partida para buscar a tu rival en el juego, registra resultados y lleva tu rango, PR y medallas durante la temporada.") +
  p(`Si hay un problema en tu partida, toca ${b("Llamar juez")} y el staff te atiende.`), C.card)}

${tournamentsHtml}

${card(label("Paso importante") + h2("Activa los avisos en tu teléfono") +
  p("Así te llega el recordatorio del torneo, la apertura del check-in y tu mesa con el rival y la contraseña, aunque no tengas la app abierta.") +
  pushSteps(site) +
  `<div style="height:10px;line-height:10px;font-size:10px;">&nbsp;</div>`)}

${card(label("Primeros pasos") + h2("Aprende a usar Reta") +
  p("La guía explica cómo inscribirte, hacer check-in, encontrar a tu rival, reportar resultados y cómo funcionan los rangos y medallas.") +
  button(`${site}/guia`, "Ver la guía de Reta", "secondary") +
  `<div style="height:10px;line-height:10px;font-size:10px;">&nbsp;</div>`)}

`, FOOT_ACCOUNT());

  const tText = ts.length
    ? `\n${ts.length > 1 ? "TUS PRÓXIMOS TORNEOS" : "TU PRÓXIMO TORNEO"}\n` +
      ts.map((t) => `${t.name}\n${tournamentLines(t).join("\n")}\nCódigo: ${t.code}\n${site}/torneo/${encodeURIComponent(t.code)}`).join("\n\n") + "\n"
    : "";

  const text = `Ya tienes cuenta en Reta, ${input.username}

Reta organiza tus torneos de TCG Pocket: arma los emparejamientos, te da la contraseña de cada partida, registra resultados y lleva tu rango, PR y medallas durante la temporada. Si hay un problema en tu partida, toca "Llamar juez".
${tText}
ACTIVA LOS AVISOS EN TU TELÉFONO
Así te llega el recordatorio del torneo, la apertura del check-in y tu mesa aunque no tengas la app abierta.

iPhone:
1. Abre retatcg.vercel.app en Safari.
2. Toca Compartir y elige "Agregar a inicio".
3. Abre Reta desde el ícono nuevo.
4. Ve a Perfil → Ajustes → Avisos en este teléfono y toca Permitir.
(En iPhone los avisos solo funcionan desde la app instalada.)

Android:
1. Abre retatcg.vercel.app en Chrome.
2. Ve a Perfil → Ajustes → Avisos en este teléfono y toca Permitir.

Ajustes: ${site}/ajustes

APRENDE A USAR RETA
${site}/guia

Recibes este correo porque creaste una cuenta en Reta con esta dirección. Si no fuiste tú, responde a este correo.
Reta es una app independiente, sin afiliación con The Pokémon Company ni Nintendo.
`;

  return { subject, preheader, html, text };
}

// ───────── Recordatorio de mazo · Hoy hay torneo · Boletín semanal ─────────

export type ListedTournament = MailTournament & {
  club?: string | null;
  formatText: string;     // "Suizo 4 rondas Bo1 + Top 4 Bo3"
  categoryText: string;   // "Comunitario"
  seatsTaken: number;
  capacity: number;
  inviteOnly: boolean;
};

const AMBER = "#FFB020";

function seatsLine(t: ListedTournament): string {
  const left = Math.max(0, t.capacity - t.seatsTaken);
  return left > 0 ? `Quedan ${left} de ${t.capacity} lugares` : `Cupo lleno (${t.capacity}): entras a lista de espera`;
}

/** Formato legible desde los campos del torneo. */
export function formatText(f: { format: string; swiss_rounds: number; swiss_best_of: number; top_cut: number; top_best_of: number; group_count?: number; group_advance?: number }): string {
  if (f.format === "single_elim") return `Eliminación directa Bo${f.top_best_of}`;
  if (f.format === "groups") return `${f.group_count ?? 4} grupos Bo${f.swiss_best_of} + Play offs Bo${f.top_best_of}`;
  const swiss = `Suizo ${f.swiss_rounds} rondas Bo${f.swiss_best_of}`;
  return f.format === "swiss_topcut" && f.top_cut >= 2 ? `${swiss} + Top ${f.top_cut} Bo${f.top_best_of}` : swiss;
}

export function deckReminderMail(input: { username: string; siteUrl: string; tournament: MailTournament; fixedDeck: boolean }): Mail {
  const site = input.siteUrl.replace(/\/$/, "");
  const t = input.tournament;
  const w = when(t.startsAt);
  const subject = `Falta tu mazo para ${t.name}`;
  const preheader = `Súbelo antes de que empiece: ${w.day} · ${w.time}. Toma un minuto.`;
  const url = `${site}/torneo/${encodeURIComponent(t.code)}/mazo`;
  const inner = card(
    label("Falta tu mazo", AMBER) +
    `<h1 style="margin:0 0 14px 0;font-family:${FONT};font-size:30px;line-height:1.12;font-weight:800;color:${C.white};">Sube tu mazo para ${esc(t.name)}, ${esc(input.username)}</h1>` +
    p(`Este torneo pide registrar tu mazo antes de empezar y todavía no lo has subido.${input.fixedDeck ? " Es mazo fijo: juegas con el mismo mazo todo el torneo." : ""}`) +
    tournamentLines(t).map((l) => p(esc(l), C.ink3, 15, "margin-bottom:6px;")).join("") +
    `<div style="height:8px;line-height:8px;font-size:8px;">&nbsp;</div>` +
    steps([
      `Abre el torneo con el botón de abajo e inicia sesión si te lo pide.`,
      `Sube una ${b("captura de tu mazo completo")} (las 20 cartas) desde Pocket.`,
      `Escribe el arquetipo, marca las casillas y toca ${b("Enviar mazo")}.`,
    ]) +
    button(url, "Subir mi mazo") +
    p(`Si el teléfono no te deja subir la captura, hazlo desde la computadora.`, C.ink2, 14, "margin-top:12px;"),
  ) + card(label("Para que no se te pase") + h2("Activa los avisos en tu teléfono") +
      p("Así te llega el check-in y tu mesa con el rival y la contraseña, aunque no tengas la app abierta.") + pushSteps(site) +
      `<div style="height:10px;line-height:10px;font-size:10px;">&nbsp;</div>`);
  const html = shell(site, subject, preheader, inner, FOOT_TOURNAMENT());
  const text = `Sube tu mazo para ${t.name}, ${input.username}

Este torneo pide registrar tu mazo antes de empezar y todavía no lo has subido.${input.fixedDeck ? " Es mazo fijo: juegas con el mismo mazo todo el torneo." : ""}
${tournamentLines(t).join("\n")}

1. Abre ${url}
2. Sube una captura de tu mazo completo (las 20 cartas).
3. Escribe el arquetipo, marca las casillas y toca Enviar mazo.

Si el teléfono no te deja subir la captura, hazlo desde la computadora.

Activa los avisos para que te llegue el check-in y tu mesa: ${site}/ajustes (en iPhone, primero instala la app: Compartir → Agregar a inicio).
Si ya no puedes ir, entra al torneo y toca "Ya no puedo ir".
Reta es una app independiente, sin afiliación con The Pokémon Company ni Nintendo.
`;
  return { subject, preheader, html, text };
}

function listedCard(site: string, t: ListedTournament, cta: string): string {
  return card(
    `${t.club ? label(t.club, C.cyan) : ""}${h2(t.name)}` +
    tournamentLines({ ...t, status: "registered" }).slice(0, 1).map((l) => p(esc(l), C.ink3, 15, "margin-bottom:6px;")).join("") +
    p(`${esc(t.formatText)} · ${esc(t.categoryText)}`, C.ink3, 15, "margin-bottom:6px;") +
    p(esc(seatsLine(t)), t.capacity - t.seatsTaken > 0 ? C.lime : AMBER, 15, "margin-bottom:6px;font-weight:700;") +
    (t.inviteOnly ? p(`Es con invitación: pide tu lugar y el organizador te confirma antes del check-in.`, C.ink2, 14) : "") +
    `<p style="margin:4px 0 10px 0;font-family:${MONO};font-size:14px;color:${C.ink2};">Código: <b style="color:${C.lime};">${esc(t.code)}</b></p>` +
    button(`${site}/torneo/${encodeURIComponent(t.code)}`, cta) +
    `<div style="height:8px;line-height:8px;font-size:8px;">&nbsp;</div>`,
  );
}

export function todayMail(input: { username: string; siteUrl: string; unsubscribeUrl: string; tournaments: ListedTournament[] }): Mail {
  const site = input.siteUrl.replace(/\/$/, "");
  const ts = input.tournaments.slice(0, 3);
  const first = ts[0]!;
  const w = when(first.startsAt);
  const subject = ts.length > 1 ? `Hoy hay ${ts.length} torneos en Reta` : `Hoy hay torneo en Reta: ${first.name}`;
  const preheader = `Empieza a las ${w.time}. ${seatsLine(first)}.`;
  const inner =
    card(label("Hoy", C.cyan) +
      `<h1 style="margin:0 0 14px 0;font-family:${FONT};font-size:30px;line-height:1.12;font-weight:800;color:${C.white};">${esc(input.username)}, hoy se juega en Reta</h1>` +
      p(`Todavía no estás en ${ts.length > 1 ? "estos torneos" : "este torneo"}. Si quieres jugar, aún estás a tiempo.`)) +
    ts.map((t) => listedCard(site, t, t.inviteOnly ? "Pedir mi lugar" : "Inscribirme")).join("") +
    card(label("Antes de jugar") + h2("Activa los avisos") + p("Para que te llegue el check-in y tu mesa aunque no tengas la app abierta.") + pushSteps(site) +
      `<div style="height:10px;line-height:10px;font-size:10px;">&nbsp;</div>`);
  const html = shell(site, subject, preheader, inner, footNews(input.unsubscribeUrl));
  const text = `${input.username}, hoy se juega en Reta

${ts.map((t) => `${t.name}${t.club ? ` (${t.club})` : ""}
${tournamentLines({ ...t, status: "registered" }).join("\n")}
${t.formatText} · ${t.categoryText}
${seatsLine(t)}${t.inviteOnly ? "\nEs con invitación: pide tu lugar y el organizador te confirma." : ""}
${site}/torneo/${encodeURIComponent(t.code)}`).join("\n\n")}

Activa los avisos: ${site}/ajustes
Dejar de recibir estos correos: ${input.unsubscribeUrl}
Reta es una app independiente, sin afiliación con The Pokémon Company ni Nintendo.
`;
  return { subject, preheader, html, text };
}

export function weeklyMail(input: { username: string; siteUrl: string; unsubscribeUrl: string; tournaments: ListedTournament[] }): Mail {
  const site = input.siteUrl.replace(/\/$/, "");
  const ts = input.tournaments.slice(0, 6);
  const n = ts.length;
  const subject = n === 1 ? `Esta semana en Reta: ${ts[0]!.name}` : `Esta semana en Reta: ${n} torneos abiertos`;
  const preheader = ts.map((t) => `${when(t.startsAt).day.split(",")[0]} ${when(t.startsAt).time} · ${t.name}`).join(" | ").slice(0, 140);
  const inner =
    card(label("Boletín semanal") +
      `<h1 style="margin:0 0 14px 0;font-family:${FONT};font-size:30px;line-height:1.12;font-weight:800;color:${C.white};">Torneos abiertos esta semana</h1>` +
      p(`Hola, ${esc(input.username)}. Estos son los torneos con inscripción abierta en los próximos 7 días. Entra con el código o con el botón de cada uno.`)) +
    ts.map((t) => listedCard(site, t, t.inviteOnly ? "Pedir mi lugar" : "Ver e inscribirme")).join("") +
    card(label("Primeros pasos") + h2("¿Primera vez en un torneo?") +
      p("La guía explica cómo inscribirte, hacer check-in, encontrar a tu rival y reportar resultados.") +
      button(`${site}/guia`, "Ver la guía de Reta", "secondary") + `<div style="height:10px;line-height:10px;font-size:10px;">&nbsp;</div>`);
  const html = shell(site, subject, preheader, inner, footNews(input.unsubscribeUrl));
  const text = `Torneos abiertos esta semana en Reta

${ts.map((t) => `${t.name}${t.club ? ` (${t.club})` : ""}
${tournamentLines({ ...t, status: "registered" })[0]}
${t.formatText} · ${t.categoryText}
${seatsLine(t)}${t.inviteOnly ? " · con invitación" : ""}
Código: ${t.code} · ${site}/torneo/${encodeURIComponent(t.code)}`).join("\n\n")}

Guía: ${site}/guia
Dejar de recibir estos correos: ${input.unsubscribeUrl}
Reta es una app independiente, sin afiliación con The Pokémon Company ni Nintendo.
`;
  return { subject, preheader, html, text };
}

// ───────── Anuncio de torneo nuevo (lo manda un superadmin con "Avisar a todos") ─────────
export function announceMail(input: {
  username: string; siteUrl: string; unsubscribeUrl: string; tournament: ListedTournament;
  prizes: string[]; badge: { name: string; subtitle: string | null; premiumTop: number } | null;
}): Mail {
  const site = input.siteUrl.replace(/\/$/, "");
  const t = input.tournament;
  const w = when(t.startsAt);
  const subject = `Nuevo torneo en Reta: ${t.name}`;
  const preheader = `Empieza el ${w.day} a las ${w.time}. ${seatsLine(t)}.`;
  const prizesHtml = input.prizes.length
    ? card(label("Premios") + input.prizes.map((x) => p(esc(x), C.ink, 16, "margin-bottom:6px;")).join("") + `<div style="height:6px;line-height:6px;font-size:6px;">&nbsp;</div>`)
    : "";
  const badgeHtml = input.badge
    ? card(label("Medalla especial", C.lime) + h2(input.badge.name) +
        p(`Solo la gana quien termina este torneo, numerada por su lugar final. El campeón y el top ${input.badge.premiumTop} la reciben en versión holográfica. Queda para siempre en tu colección de medallas.`) +
        `<div style="height:6px;line-height:6px;font-size:6px;">&nbsp;</div>`)
    : "";
  const inner =
    card(label("Nuevo torneo", C.cyan) +
      `<h1 style="margin:0 0 14px 0;font-family:${FONT};font-size:30px;line-height:1.12;font-weight:800;color:${C.white};">${esc(input.username)}, se abrió un torneo nuevo</h1>` +
      p("La inscripción ya está abierta. Entra, apártate tu lugar e invita a tus amigos con tu código.")) +
    listedCard(site, t, t.inviteOnly ? "Pedir mi lugar" : "Inscribirme") + prizesHtml + badgeHtml;
  const html = shell(site, subject, preheader, inner, footNews(input.unsubscribeUrl));
  const text = `${input.username}, se abrió un torneo nuevo en Reta

${t.name}${t.club ? ` (${t.club})` : ""}
${tournamentLines({ ...t, status: "registered" }).join("\n")}
${t.formatText} · ${t.categoryText}
${seatsLine(t)}
${input.prizes.length ? `\nPremios:\n${input.prizes.map((x) => `· ${x}`).join("\n")}\n` : ""}${input.badge ? `\nMedalla especial: ${input.badge.name}. Solo la gana quien lo termina; el campeón y el top ${input.badge.premiumTop} la reciben en versión holográfica.\n` : ""}
Inscríbete: ${site}/torneo/${encodeURIComponent(t.code)}
Dejar de recibir estos correos: ${input.unsubscribeUrl}
Reta es una app independiente, sin afiliación con The Pokémon Company ni Nintendo.
`;
  return { subject, preheader, html, text };
}

// ───────── Check-in abierto ─────────

export function checkinMail(input: { username: string; siteUrl: string; tournament: MailTournament }): Mail {
  const site = input.siteUrl.replace(/\/$/, "");
  const t = input.tournament;
  const w = when(t.startsAt);
  const subject = `Ya abrió el check-in de ${t.name}`;
  const preheader = `Hazlo antes de las ${w.time} o pierdes tu lugar. Toma un toque.`;
  const url = `${site}/torneo/${encodeURIComponent(t.code)}/checkin`;
  const inner = card(
    label("Check-in abierto") +
    `<h1 style="margin:0 0 14px 0;font-family:${FONT};font-size:30px;line-height:1.12;font-weight:800;color:${C.white};">${esc(input.username)}, confirma que vas a jugar ${esc(t.name)}</h1>` +
    p(`Ya abrió el check-in. Tienes hasta las ${b(w.time)} (hora del centro de México). Si no lo haces, pierdes tu lugar y cuenta como falta.`) +
    button(url, "Hacer check-in") +
    `<div style="height:14px;line-height:14px;font-size:14px;">&nbsp;</div>` +
    steps([
      `Toca ${b("Hacer check-in")} e inicia sesión si te lo pide.`,
      `A las ${w.time} sale tu mesa con tu rival y la contraseña de la partida.`,
      `Ten Pocket abierto para buscar a tu rival con esa contraseña.`,
    ]),
  ) + card(label("Para que no se te pase") + h2("Activa los avisos en tu teléfono") +
      p("Así te llega tu mesa con el rival y la contraseña en cuanto salga, aunque no tengas la app abierta.") + pushSteps(site) +
      `<div style="height:10px;line-height:10px;font-size:10px;">&nbsp;</div>`);
  const html = shell(site, subject, preheader, inner, FOOT_TOURNAMENT());
  const text = `${input.username}, ya abrió el check-in de ${t.name}

Hazlo antes de las ${w.time} (hora del centro de México). Si no lo haces, pierdes tu lugar y cuenta como falta.
${url}

A las ${w.time} sale tu mesa con tu rival y la contraseña de la partida. Ten Pocket abierto.

Activa los avisos para que te llegue tu mesa: ${site}/ajustes (en iPhone, primero instala la app: Compartir → Agregar a inicio).
Si ya no puedes ir, entra al torneo y toca "Ya no puedo ir".
Reta es una app independiente, sin afiliación con The Pokémon Company ni Nintendo.
`;
  return { subject, preheader, html, text };
}

// ───────── Mesa sin resultado (ritmo por ventana) ─────────

export function unplayedMail(input: { username: string; siteUrl: string; tournament: string; table: number; matchId: string; dueAt: string; top: boolean }): Mail {
  const site = input.siteUrl.replace(/\/$/, "");
  const w = when(input.dueAt);
  const subject = `Tu mesa ${input.table} quedó sin resultado: responde antes de las ${w.time}`;
  const preheader = "Gané, Perdí o No jugamos. Toma un toque.";
  const url = `${site}/mesa/${encodeURIComponent(input.matchId)}`;
  const fallback = input.top ? "pasa el mejor sembrado de la tabla" : "cuenta como empate";
  const inner = card(
    label("Mesa sin resultado") +
    `<h1 style="margin:0 0 14px 0;font-family:${FONT};font-size:30px;line-height:1.12;font-weight:800;color:${C.white};">${esc(input.username)}, ¿qué pasó en tu mesa ${input.table}?</h1>` +
    p(`Se cerró la ronda de ${b(esc(input.tournament))} y tu mesa no tiene resultado. Tienes hasta las ${b(w.time)} (hora del centro de México) para decir qué pasó.`) +
    button(url, "Responder") +
    `<div style="height:14px;line-height:14px;font-size:14px;">&nbsp;</div>` +
    steps([
      `Toca ${b("Responder")} y elige ${b("Gané")}, ${b("Perdí")} o ${b("No jugamos")}.`,
      "Si tú y tu rival dicen lo mismo, ese es el resultado. Si solo uno responde, cuenta lo que dijo.",
      `Si nadie responde, ${fallback}. Si se contradicen, el juez lo revisa.`,
    ]),
  );
  const html = shell(site, subject, preheader, inner, FOOT_TOURNAMENT());
  const text = `${input.username}, tu mesa ${input.table} de ${input.tournament} quedó sin resultado.

Di qué pasó antes de las ${w.time} (hora del centro de México): Gané, Perdí o No jugamos.
${url}

Si tú y tu rival dicen lo mismo, ese es el resultado. Si solo uno responde, cuenta lo que dijo.
Si nadie responde, ${fallback}. Si se contradicen, el juez lo revisa.
Reta es una app independiente, sin afiliación con The Pokémon Company ni Nintendo.
`;
  return { subject, preheader, html, text };
}

// ───────── Cambio de rondas por los inscritos ─────────

export function formatChangeMail(input: { username: string; siteUrl: string; tournament: string; code: string; players: number; fromRounds: number; rounds: number; topText: string | null; lastRoundAt: string | null }): Mail {
  const site = input.siteUrl.replace(/\/$/, "");
  const r = (n: number) => `${n} ${n === 1 ? "ronda" : "rondas"}`;
  const subject = `${input.tournament} se juega a ${r(input.rounds)}`;
  const preheader = `Hay ${input.players} jugadores: el torneo se ajustó y ya salió tu mesa.`;
  const url = `${site}/torneo/${encodeURIComponent(input.code)}`;
  const last = input.lastRoundAt ? when(input.lastRoundAt) : null;
  const inner = card(
    label("Cambio de formato", C.cyan) +
    `<h1 style="margin:0 0 14px 0;font-family:${FONT};font-size:30px;line-height:1.12;font-weight:800;color:${C.white};">${esc(input.username)}, ${esc(input.tournament)} se juega a ${r(input.rounds)}</h1>` +
    p(`Empezó con ${b(String(input.players))} jugadores, así que el suizo bajó de ${input.fromRounds} a ${b(r(input.rounds))}${input.topText ? ` y ${esc(input.topText)}` : ""}. Así nadie juega dos veces contra el mismo rival y el torneo termina antes.`) +
    (last ? p(`La última ronda sale el ${b(`${last.day} a las ${last.time}`)} (hora del centro de México).`) : "") +
    p("Tu mesa de la ronda 1 ya salió: entra para ver a tu rival y acordar la hora.") +
    button(url, "Ver el torneo") +
    `<div style="height:10px;line-height:10px;font-size:10px;">&nbsp;</div>`,
  );
  const html = shell(site, subject, preheader, inner, FOOT_TOURNAMENT());
  const text = `${input.username}, ${input.tournament} se juega a ${r(input.rounds)}

Empezó con ${input.players} jugadores, así que el suizo bajó de ${input.fromRounds} a ${r(input.rounds)}${input.topText ? ` y ${input.topText}` : ""}.
${last ? `La última ronda sale el ${last.day} a las ${last.time} (hora del centro de México).\n` : ""}Tu mesa de la ronda 1 ya salió: ${url}
Reta es una app independiente, sin afiliación con The Pokémon Company ni Nintendo.
`;
  return { subject, preheader, html, text };
}

// ───────── Novedad: medallas por torneo (diciembre 2026) ─────────

export function medalsNewsMail(input: {
  username: string; siteUrl: string; unsubscribeUrl: string;
  /** Copa Pioneros con inscripción abierta: código y si ya está inscrito. */ copa: { code: string; registered: boolean } | null;
}): Mail {
  const site = input.siteUrl.replace(/\/$/, "");
  const subject = "Reta estrena medallas: cada torneo te da la suya";
  const preheader = "Campeón, top y participante, numeradas por tu lugar final. La Copa Pioneros es la primera con medalla especial.";
  const img = `<tr><td style="padding:0 0 16px 0;"><img src="${esc(site)}/email/medallas-sistema.png" width="600" height="541" alt="Medalla especial de la Copa Pioneros en sus tres versiones (campeón, top 4 y participante) y las bases de cada categoría: cuadrado para casual, rombo para comunitario, hexágono para clasificatorio y estrella para mayor." style="display:block;border:0;width:100%;max-width:600px;height:auto;background:${C.inner};color:${C.ink3};font-family:${FONT};font-size:14px;"></td></tr>`;
  const copa = input.copa
    ? card(label("Copa Pioneros", C.cyan) + h2(input.copa.registered ? "Tu primera medalla especial" : "La primera medalla especial") +
        p(input.copa.registered
          ? "Ya estás inscrito. Es el primer torneo con medalla especial: estrella doble con listón. El campeón y el top 4 la reciben holográfica."
          : "Es el primer torneo con medalla especial: estrella doble con listón. El campeón y el top 4 la reciben holográfica. Todavía hay lugar.") +
        button(`${site}/torneo/${encodeURIComponent(input.copa.code)}`, input.copa.registered ? "Ver la Copa Pioneros" : "Inscribirme") +
        `<div style="height:10px;line-height:10px;font-size:10px;">&nbsp;</div>`)
    : "";
  const inner =
    card(label("Novedad") +
      `<h1 style="margin:0 0 14px 0;font-family:${FONT};font-size:30px;line-height:1.12;font-weight:800;color:${C.white};">${esc(input.username)}, ahora cada torneo te da su medalla</h1>` +
      p("Todos los que terminan un torneo se llevan su medalla, numerada por su lugar final. Se juntan en tu colección y se quedan para siempre.")) +
    img +
    card(label("Cómo se lee una medalla") + steps([
      `${b("La base")} dice la categoría: cuadrado, rombo, hexágono o estrella. Los torneos especiales llevan estrella doble con listón.`,
      `${b("La gema")} es la firma de cada torneo: forma y color que no se repiten en la temporada.`,
      `${b("El acabado")} dice tu lugar: holográfico para el campeón, metálico para el top y plano para participante.`,
      `${b("El top crece con el torneo")}: top 2 con menos de 8 jugadores, top 4 desde 8 y top 8 desde 16.`,
    ])) +
    card(label("En tu perfil") + h2("Vitrina y título") +
      p(`Elige hasta 3 medallas para la vitrina de tu tarjeta de cazador y usa una como título, por ejemplo ${b("Campeón · Copa Pioneros")}. Lo eliges en ${b("Perfil → Medallas")}.`) +
      button(`${site}/perfil/medallas`, "Ver mis medallas", "secondary") +
      `<div style="height:10px;line-height:10px;font-size:10px;">&nbsp;</div>`) +
    card(label("Torneos con requisito") +
      p(`Algunos torneos piden rango o medallas Top de la temporada para entrar; si piden las dos cosas, basta con una. A la ${b("Final de Temporada")} entras con rango Cazador Experto o con 3 medallas Top de torneos comunitarios o superiores.`)) +
    copa +
    card(p(`Las medallas de logros de antes ya no se ganan; las que tenías siguen en tu historial y sus títulos siguen disponibles. Si tenías ${b("Fundador")} o ${b("Reclutador")}, ya están en tu colección como medallas especiales.`, C.ink3, 15) +
      button(`${site}/guia/medallas`, "Cómo funcionan las medallas", "secondary") +
      `<div style="height:10px;line-height:10px;font-size:10px;">&nbsp;</div>`, C.inner);
  const html = shell(site, subject, preheader, inner, footNews(input.unsubscribeUrl));
  const text = `${input.username}, ahora cada torneo te da su medalla

Todos los que terminan un torneo se llevan su medalla, numerada por su lugar final.

Cómo se lee una medalla:
· La base dice la categoría: cuadrado (casual), rombo (comunitario), hexágono (clasificatorio) o estrella (mayor). Los especiales llevan estrella doble con listón.
· La gema es la firma de cada torneo.
· El acabado dice tu lugar: holográfico para el campeón, metálico para el top y plano para participante.
· El top crece con el torneo: top 2 con menos de 8 jugadores, top 4 desde 8 y top 8 desde 16.

Vitrina y título: elige hasta 3 medallas para tu tarjeta y usa una como título en Perfil → Medallas: ${site}/perfil/medallas

Torneos con requisito: algunos piden rango o medallas Top; basta con cumplir uno. A la Final de Temporada entras con rango Cazador Experto o 3 medallas Top de torneos comunitarios o superiores.
${input.copa ? `\nCopa Pioneros: el primer torneo con medalla especial. El campeón y el top 4 la reciben holográfica. ${site}/torneo/${encodeURIComponent(input.copa.code)}\n` : ""}
Las medallas de logros de antes ya no se ganan; siguen en tu historial. Si tenías Fundador o Reclutador, ya están en tu colección como medallas especiales.
Cómo funcionan: ${site}/guia/medallas

Dejar de recibir estos correos: ${input.unsubscribeUrl}
Reta es una app independiente, sin afiliación con The Pokémon Company ni Nintendo.
`;
  return { subject, preheader, html, text };
}

// ───────── Copa por empezar: a los inscritos (avísanos si no puedes + activa avisos) y a quien no se ha inscrito ─────────

function lowerDay(iso: string) { const w = when(iso); return { ...w, day: w.day.charAt(0).toLowerCase() + w.day.slice(1) }; }

export function copaStayMail(input: { username: string; siteUrl: string; tournament: MailTournament; players: number; withPush: number }): Mail {
  const site = input.siteUrl.replace(/\/$/, "");
  const t = input.tournament;
  const w = lowerDay(t.startsAt);
  const url = `${site}/torneo/${encodeURIComponent(t.code)}`;
  const subject = `Mañana arranca ${t.name}: así no te pierdes tu mesa`;
  const preheader = `Tu primera mesa sale el ${w.day} a las ${w.time}. Activa los avisos y te llega en cuanto salga.`;
  const inner =
    card(label("Mañana · " + w.time) +
      `<h1 style="margin:0 0 14px 0;font-family:${FONT};font-size:30px;line-height:1.12;font-weight:800;color:${C.white};">${esc(input.username)}, mañana arranca ${esc(t.name)}</h1>` +
      p(`Tu primera mesa sale el ${b(`${w.day} a las ${w.time}`)} (hora del centro de México) con tu rival y la contraseña de la partida. Tienes ${b("24 horas")} para jugarla y cada día sale una ronda nueva a la misma hora.`) +
      button(url, "Ver la Copa", "secondary") + `<div style="height:8px;line-height:8px;font-size:8px;">&nbsp;</div>`) +
    card(label("Lo más importante", C.cyan) + h2("Activa los avisos hoy") +
      p(`De los ${input.players} inscritos, solo ${b(String(input.withPush))} tienen los avisos activos. Sin avisos, tu mesa sale y no te enteras, y si no juegas en 24 horas la ronda se puede perder. Con los avisos te llega tu mesa al instante y un recordatorio 6 horas antes de que cierre la ronda. Toma dos minutos:`) +
      pushSteps(site) + `<div style="height:10px;line-height:10px;font-size:10px;">&nbsp;</div>`) +
    card(label("Si ya no puedes jugar", "#FFB020") +
      p(`Avísanos hoy: entra al torneo y toca ${b("Ya no puedo ir")}. Liberar tu lugar antes de que empiece no cuenta como falta, y así las mesas se arman solo con quienes sí van a jugar.`) +
      button(url, "Ir al torneo", "secondary") + `<div style="height:8px;line-height:8px;font-size:8px;">&nbsp;</div>`, C.inner);
  const html = shell(site, subject, preheader, inner, FOOT_TOURNAMENT());
  const text = `${input.username}, mañana arranca ${t.name}

Tu primera mesa sale el ${w.day} a las ${w.time} (hora del centro de México) con tu rival y la contraseña. Tienes 24 horas para jugarla y cada día sale una ronda nueva a la misma hora.
${url}

ACTIVA LOS AVISOS HOY
De los ${input.players} inscritos, solo ${input.withPush} tienen los avisos activos. Sin avisos, tu mesa sale y no te enteras, y si no juegas en 24 horas la ronda se puede perder.

iPhone:
1. Abre retatcg.vercel.app en Safari.
2. Toca Compartir y elige "Agregar a inicio".
3. Abre Reta desde el ícono nuevo.
4. Ve a Perfil → Ajustes → Avisos en este teléfono y toca Permitir.
(En iPhone los avisos solo funcionan desde la app instalada.)

Android:
1. Abre retatcg.vercel.app en Chrome.
2. Ve a Perfil → Ajustes → Avisos en este teléfono y toca Permitir.

Ajustes: ${site}/ajustes

SI YA NO PUEDES JUGAR
Entra al torneo y toca "Ya no puedo ir". Liberar tu lugar antes de que empiece no cuenta como falta.
Reta es una app independiente, sin afiliación con The Pokémon Company ni Nintendo.
`;
  return { subject, preheader, html, text };
}

// ───────── Copa en pausa: a todos los inscritos (aviso de servicio, no promocional) ─────────

export function copaPauseMail(input: { username: string; siteUrl: string; code: string }): Mail {
  const site = input.siteUrl.replace(/\/$/, "");
  const url = `${site}/torneo/${encodeURIComponent(input.code)}`;
  const subject = "Pausamos la Copa Pioneros";
  const preheader = "La reiniciamos con horarios fijos y recordatorios en tu calendario. No necesitas hacer nada.";
  const inner =
    card(label("Copa en pausa", "#FFB020") +
      `<h1 style="margin:0 0 14px 0;font-family:${FONT};font-size:30px;line-height:1.12;font-weight:800;color:${C.white};">${esc(input.username)}, pausamos la Copa Pioneros</h1>` +
      p(`Con 24 horas por ronda casi nadie coincidió con su rival. Vamos a reiniciarla con ${b("horarios fijos")} y ${b("recordatorios en tu calendario")}.`) +
      p(`No necesitas hacer nada: en unos días te llega la fecha nueva por correo. Resultados y sanciones de estas rondas quedan anulados.`) +
      button(url, "Ver la Copa", "secondary") + `<div style="height:8px;line-height:8px;font-size:8px;">&nbsp;</div>`);
  const html = shell(site, subject, preheader, inner, FOOT_TOURNAMENT());
  const text = `${input.username}, pausamos la Copa Pioneros

Con 24 horas por ronda casi nadie coincidió con su rival. Vamos a reiniciarla con horarios fijos y recordatorios en tu calendario.

No necesitas hacer nada: en unos días te llega la fecha nueva por correo. Resultados y sanciones de estas rondas quedan anulados.
${url}

Reta es una app independiente, sin afiliación con The Pokémon Company ni Nintendo.
`;
  return { subject, preheader, html, text };
}

// ───────── Tu partida: hora fijada con invitación de calendario ─────────

export function matchTimeMail(input: {
  username: string; siteUrl: string; matchId: string; tournament: string; rival: string; table: number;
  round: number; stage: string; startsAt: string; updated: boolean; source: string | null; noShowMinutes: number | null;
}): Mail {
  const site = input.siteUrl.replace(/\/$/, "");
  const w = lowerDay(input.startsAt);
  const url = `${site}/mesa/${encodeURIComponent(input.matchId)}`;
  const ronda = input.stage === "top" ? "Top cut" : `Ronda ${input.round}`;
  const subject = input.updated ? `Cambió la hora: ${w.day}, ${w.time} vs ${input.rival}` : `Tu partida: ${w.day}, ${w.time} vs ${input.rival}`;
  const preheader = `${input.tournament} · ${ronda}, mesa ${input.table}. Ya va en tu calendario con aviso 30 y 10 minutos antes.`;
  const why = input.updated ? "Tu rival y tú acordaron esta hora nueva; el evento de tu calendario se actualiza solo."
    : input.source === "comun" ? "Es una hora que los dos marcaron en su disponibilidad."
    : "Es la hora base del torneo: no coincidieron en otra hora que marcaran los dos.";
  const inner =
    card(label(`${ronda} · Mesa ${input.table}`, C.cyan) +
      `<p style="margin:0 0 6px 0;font-family:${FONT};font-size:16px;line-height:1.3;color:${C.ink3};">${esc(input.username)}, juegas contra <b style="color:${C.white};">${esc(input.rival)}</b></p>` +
      `<p style="margin:0 0 2px 0;font-family:${FONT};font-size:34px;line-height:1.1;font-weight:800;color:${C.white};">${esc(w.day.charAt(0).toUpperCase() + w.day.slice(1))}</p>` +
      `<p style="margin:0 0 12px 0;font-family:${MONO};font-size:44px;line-height:1.1;font-weight:700;color:${C.lime};">${esc(w.time)}</p>` +
      p(`Hora del centro de México. ${why}`, C.ink3, 15) +
      button(url, "Ir a mi mesa") + `<div style="height:8px;line-height:8px;font-size:8px;">&nbsp;</div>`) +
    card(label("A la hora") + steps([
      `Entra a tu mesa y toca ${b("Estoy en la mesa")}. Cuenta desde 30 minutos antes.`,
      `Usa la ${b("contraseña de la partida")} que aparece ahí para buscar a tu rival en Pocket.`,
      input.noShowMinutes ? `Si tu rival no llega en ${input.noShowMinutes} minutos, puedes reclamar la victoria desde la mesa.` : `Si tu rival no llega, toca ${b("Juez")} en la mesa.`,
      `¿No puedes a esa hora? Propón otra desde la mesa; si tu rival la acepta, te llega el cambio.`,
    ]), C.inner);
  const html = shell(site, subject, preheader, inner, FOOT_TOURNAMENT());
  const text = `${input.username}, juegas contra ${input.rival}
${input.tournament} · ${ronda}, mesa ${input.table}

${w.day}, ${w.time} (hora del centro de México)
${why}

A la hora: entra a tu mesa y toca "Estoy en la mesa" (cuenta desde 30 minutos antes); ahí está la contraseña de la partida.
${input.noShowMinutes ? `Si tu rival no llega en ${input.noShowMinutes} minutos, puedes reclamar la victoria desde la mesa.` : "Si tu rival no llega, toca Juez en la mesa."}
¿No puedes a esa hora? Propón otra desde la mesa.
${url}

Reta es una app independiente, sin afiliación con The Pokémon Company ni Nintendo.
`;
  return { subject, preheader, html, text };
}

export function copaInviteMail(input: { username: string; siteUrl: string; unsubscribeUrl: string; tournament: MailTournament; players: number; capacity: number; prizes: string[] }): Mail {
  const site = input.siteUrl.replace(/\/$/, "");
  const t = input.tournament;
  const w = lowerDay(t.startsAt);
  const url = `${site}/torneo/${encodeURIComponent(t.code)}`;
  const left = Math.max(0, input.capacity - input.players);
  const subject = `Todavía hay lugar en ${t.name}: arranca mañana`;
  const preheader = `${input.players} inscritos y ya da PR. Medalla especial que solo se gana en este torneo.`;
  const inner =
    card(label("Arranca mañana", C.cyan) +
      `<h1 style="margin:0 0 14px 0;font-family:${FONT};font-size:30px;line-height:1.12;font-weight:800;color:${C.white};">${esc(input.username)}, todavía alcanzas lugar en ${esc(t.name)}</h1>` +
      p(`Empieza el ${b(`${w.day} a las ${w.time}`)} (hora del centro de México). Ya hay ${b(String(input.players))} inscritos, así que el torneo ${b("da PR")} para el ranking de la temporada. Quedan ${left} lugares y la inscripción cierra al empezar.`) +
      button(url, "Inscribirme") + `<div style="height:8px;line-height:8px;font-size:8px;">&nbsp;</div>`) +
    card(label("Por qué jugarla") + steps([
      `${b("Medalla especial Copa Pioneros")}: solo se gana en este torneo. La recibe todo el que lo termine, numerada por su lugar; holográfica para el campeón y el top 4.`,
      `${b("Premios")} (cartas a elección): ${input.prizes.map(esc).join("; ")}.`,
      `${b("Cabe en tu semana")}: una ronda al día con 24 horas para jugarla, desde tu casa. No tienes que registrar mazo.`,
      `${b("La app hace el resto")}: te da tu rival y la contraseña de la partida, y lleva la tabla.`,
    ])) +
    card(label("Juega con tus amigos") + h2("Invítalos y gana la medalla Reclutador") +
      p(`Comparte tu enlace de invitación. Cuando un amigo que invitaste termina su primer torneo, ganas la medalla ${b("Reclutador")}.`) +
      button(`${site}/invitar`, "Invitar amigos", "secondary") + `<div style="height:8px;line-height:8px;font-size:8px;">&nbsp;</div>`) +
    card(p(`Si te inscribes, activa los avisos para que te llegue tu mesa en cuanto salga: ${b("Perfil → Ajustes → Avisos en este teléfono")}. En iPhone, primero instala la app desde Safari con ${b("Compartir → Agregar a inicio")}.`, C.ink3, 15) +
      button(`${site}/ajustes`, "Activar avisos", "secondary") + `<div style="height:8px;line-height:8px;font-size:8px;">&nbsp;</div>`, C.inner);
  const html = shell(site, subject, preheader, inner, footNews(input.unsubscribeUrl));
  const text = `${input.username}, todavía alcanzas lugar en ${t.name}

Empieza el ${w.day} a las ${w.time} (hora del centro de México). Ya hay ${input.players} inscritos, así que el torneo da PR. Quedan ${left} lugares.
Inscríbete: ${url}

Por qué jugarla:
· Medalla especial Copa Pioneros: solo se gana en este torneo; holográfica para el campeón y el top 4.
· Premios (cartas a elección): ${input.prizes.join("; ")}.
· Una ronda al día con 24 horas para jugarla. No tienes que registrar mazo.
· La app te da tu rival y la contraseña de la partida.

Invita a tus amigos y gana la medalla Reclutador cuando uno termine su primer torneo: ${site}/invitar
Activa los avisos: ${site}/ajustes (en iPhone, primero Compartir → Agregar a inicio en Safari).

Dejar de recibir estos correos: ${input.unsubscribeUrl}
Reta es una app independiente, sin afiliación con The Pokémon Company ni Nintendo.
`;
  return { subject, preheader, html, text };
}
