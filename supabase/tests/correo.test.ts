// Plantilla del correo de bienvenida: contenido, enlaces y escape de texto.
import { describe, expect, it } from "vitest";
import { deckReminderMail, esc, formatText, todayMail, weeklyMail, welcomeMail } from "../functions/mail/template";

const SITE = "https://retatcg.vercel.app";

describe("correo de bienvenida", () => {
  it("trae bienvenida, pasos de avisos, guía y aviso de no afiliación", () => {
    const m = welcomeMail({ username: "Kairo", siteUrl: SITE + "/", tournaments: [] });
    expect(m.subject).toBe("Te damos la bienvenida a Reta, Kairo");
    for (const s of ["Ya tienes cuenta en Reta, Kairo", "Agregar a inicio", "Avisos en este teléfono", `${SITE}/ajustes`, `${SITE}/guia`, `${SITE}/email/reta-logo.png`, "sin afiliación"]) {
      expect(m.html).toContain(s);
    }
    expect(m.html).not.toContain("Tu próximo torneo");
    expect(m.text).toContain(`${SITE}/guia`);
    expect(m.html).not.toMatch(/<svg|<script/i);
  });

  it("incluye el torneo con fecha y check-in en hora de México", () => {
    const m = welcomeMail({ username: "Kairo", siteUrl: SITE, tournaments: [
      { name: "Reta Zero - Torneo Beta testers", code: "RETA-31", startsAt: "2026-11-30T00:00:00Z", checkinMinutes: 30, pace: "en_vivo", status: "registered" },
    ] });
    expect(m.html).toContain("Tu próximo torneo");
    expect(m.html).toContain("Domingo, 29 de noviembre · 18:00");
    expect(m.html).toContain("Check-in desde las 17:30; hazlo antes de las 18:00");
    expect(m.html).toContain(`${SITE}/torneo/RETA-31`);
    expect(m.text).toContain("RETA-31");
  });

  it("la lista de espera lo dice y el texto del usuario se escapa", () => {
    const m = welcomeMail({ username: "x", siteUrl: SITE, tournaments: [
      { name: "<b>Copa</b> & \"amigos\"", code: "COPA-12", startsAt: "2026-12-05T20:00:00Z", checkinMinutes: 30, pace: "en_vivo", status: "waitlist" },
    ] });
    expect(m.html).toContain(esc("<b>Copa</b> & \"amigos\""));
    expect(m.html).not.toContain("<b>Copa</b>");
    expect(m.html).toContain("lista de espera");
  });
});

describe("correos recurrentes (plantillas)", () => {
  const t = { name: "Reta Zero", code: "RETA-31", startsAt: "2026-11-30T00:00:00Z", checkinMinutes: 30, pace: "en_vivo", status: "registered" };
  const listed = { ...t, club: "RetadoresMX", formatText: formatText({ format: "swiss_topcut", swiss_rounds: 4, swiss_best_of: 1, top_cut: 4, top_best_of: 3 }), categoryText: "Comunitario", seatsTaken: 7, capacity: 16, inviteOnly: true };

  it("mazo: lleva al formulario del mazo y no tiene baja promocional", () => {
    const m = deckReminderMail({ username: "Aaron", siteUrl: SITE, tournament: t, fixedDeck: true });
    expect(m.subject).toBe("Falta tu mazo para Reta Zero");
    expect(m.html).toContain(`${SITE}/torneo/RETA-31/mazo`);
    expect(m.html).toContain("mazo fijo");
    expect(m.html).not.toContain("Dejar de recibir");
  });

  it("hoy y boletín: formato, lugares, invitación y enlace de baja", () => {
    const unsub = `${SITE}/baja/abc`;
    const h = todayMail({ username: "Dave", siteUrl: SITE, unsubscribeUrl: unsub, tournaments: [listed] });
    expect(h.subject).toBe("Hoy hay torneo en Reta: Reta Zero");
    for (const s of ["Suizo 4 rondas Bo1 + Top 4 Bo3", "Quedan 9 de 16 lugares", "Pedir mi lugar", unsub]) expect(h.html).toContain(s);
    const w = weeklyMail({ username: "sk", siteUrl: SITE, unsubscribeUrl: unsub, tournaments: [listed, { ...listed, code: "X-1", inviteOnly: false, seatsTaken: 16 }] });
    expect(w.subject).toBe("Esta semana en Reta: 2 torneos abiertos");
    expect(w.html).toContain("Cupo lleno (16)");
    expect(w.text).toContain(unsub);
  });
});

describe("correo de check-in (plantilla)", () => {
  it("lleva a la pantalla de check-in con la hora límite", async () => {
    const { checkinMail } = await import("../functions/mail/template");
    const m = checkinMail({ username: "Aaron", siteUrl: SITE, tournament: { name: "Reta Zero", code: "RETA-31", startsAt: "2026-11-30T00:00:00Z", checkinMinutes: 30, pace: "en_vivo", status: "registered" } });
    expect(m.subject).toBe("Ya abrió el check-in de Reta Zero");
    expect(m.html).toContain(`${SITE}/torneo/RETA-31/checkin`);
    expect(m.html).toContain("18:00");
  });
});

describe("anuncio de torneo nuevo (plantilla)", () => {
  it("trae el torneo, los premios, la medalla especial y la baja", async () => {
    const { announceMail } = await import("../functions/mail/template");
    const unsub = `${SITE}/baja/tok`;
    const m = announceMail({
      username: "Kairo", siteUrl: SITE, unsubscribeUrl: unsub,
      tournament: { name: "Reta Uno: Copa Pioneros", code: "RETA-63", startsAt: "2026-12-11T18:00:00Z", checkinMinutes: 30, pace: "ventana", status: "registered",
        club: null, formatText: "4 rondas suizas Bo1 y top 4 Bo3", categoryText: "Comunitario", seatsTaken: 3, capacity: 32, inviteOnly: false },
      prizes: ["1.º: Carta ★★ a elección", "Top 4: Carta ◆◆◆◆ (ex) a elección"],
      badge: { name: "Copa Pioneros", subtitle: "Reta Uno · diciembre 2026", premiumTop: 4 },
    });
    expect(m.subject).toBe("Nuevo torneo en Reta: Reta Uno: Copa Pioneros");
    for (const s of ["se abrió un torneo nuevo", "Premios", "Carta ★★ a elección", "Medalla especial", "top 4", `${SITE}/torneo/RETA-63`, unsub, "sin afiliación"]) expect(m.html).toContain(s);
    expect(m.text).toContain("Inscríbete: https://retatcg.vercel.app/torneo/RETA-63");
    expect(m.html).not.toMatch(/<svg|<script/i);
  });
});

describe("mesa sin resultado (plantilla)", () => {
  it("pide responder antes de la hora y explica qué pasa si nadie responde", async () => {
    const { unplayedMail } = await import("../functions/mail/template");
    const m = unplayedMail({ username: "Kairo", siteUrl: SITE, tournament: "Reta Uno: Copa Pioneros", table: 3, matchId: "abc", dueAt: "2026-12-13T01:00:00Z", top: false });
    expect(m.subject).toBe("Tu mesa 3 quedó sin resultado: responde antes de las 19:00");
    for (const s of [`${SITE}/mesa/abc`, "Gané", "No jugamos", "cuenta como empate", "sin afiliación"]) expect(m.html).toContain(s);
    expect(unplayedMail({ username: "K", siteUrl: SITE, tournament: "X", table: 1, matchId: "x", dueAt: "2026-12-13T01:00:00Z", top: true }).text).toContain("mejor sembrado");
  });
});

describe("cambio de rondas (plantilla)", () => {
  it("dice cuántos jugadores, las rondas nuevas y cuándo sale la última", async () => {
    const { formatChangeMail } = await import("../functions/mail/template");
    const m = formatChangeMail({ username: "Kairo", siteUrl: SITE, tournament: "Reta Uno: Copa Pioneros", code: "RETA-63", players: 6, fromRounds: 4, rounds: 3, topText: null, lastRoundAt: "2026-12-16T00:00:00Z" });
    expect(m.subject).toBe("Reta Uno: Copa Pioneros se juega a 3 rondas");
    for (const s of ["6", "bajó de 4", "3 rondas", "18:00", `${SITE}/torneo/RETA-63`, "sin afiliación"]) expect(m.html).toContain(s);
  });
});

describe("correo de novedad: medallas", () => {
  it("explica el sistema, respeta la baja y adapta la Copa a quien ya está inscrito", async () => {
    const { medalsNewsMail } = await import("../functions/mail/template");
    const unsub = `${SITE}/baja/tok`;
    const fuera = medalsNewsMail({ username: "Kai<ro>", siteUrl: SITE, unsubscribeUrl: unsub, copa: { code: "RETA-63", registered: false } });
    for (const s of ["Kai&lt;ro&gt;, ahora cada torneo te da su medalla", `${SITE}/email/medallas-sistema.png`, "alt=\"Medalla especial", "top 2 con menos de 8 jugadores",
      `${SITE}/perfil/medallas`, `${SITE}/guia/medallas`, "Cazador Experto", "Inscribirme", `${SITE}/torneo/RETA-63`, unsub, "sin afiliación"]) expect(fuera.html).toContain(s);
    expect(fuera.text).toContain(unsub);
    const dentro = medalsNewsMail({ username: "Kairo", siteUrl: SITE, unsubscribeUrl: unsub, copa: { code: "RETA-63", registered: true } });
    expect(dentro.html).toContain("Ya estás inscrito");
    expect(dentro.html).not.toContain("Inscribirme");
    const sinCopa = medalsNewsMail({ username: "Kairo", siteUrl: SITE, unsubscribeUrl: unsub, copa: null });
    expect(sinCopa.html).not.toContain("RETA-63");
  });
});

describe("correos de la Copa por empezar", () => {
  const t = { name: "la Copa Pioneros", code: "RETA-63", startsAt: "2026-12-12T00:00:00Z", checkinMinutes: 30, pace: "ventana", status: "registered" };
  it("a los inscritos: avisos primero y cómo liberar el lugar", async () => {
    const { copaStayMail } = await import("../functions/mail/template");
    const m = copaStayMail({ username: "Kairo", siteUrl: SITE, tournament: t, players: 8, withPush: 2 });
    for (const s of ["mañana arranca la Copa Pioneros", "solo <b", "Agregar a inicio", "Ya no puedo ir", `${SITE}/torneo/RETA-63`, `${SITE}/ajustes`]) expect(m.html).toContain(s);
  });
  it("a quien no se ha inscrito: lugares, medalla, premios, Reclutador y baja", async () => {
    const { copaInviteMail } = await import("../functions/mail/template");
    const unsub = `${SITE}/baja/tok`;
    const m = copaInviteMail({ username: "Kairo", siteUrl: SITE, unsubscribeUrl: unsub, tournament: t, players: 8, capacity: 32, prizes: ["1.º: ★★ + ★"] });
    for (const s of ["Quedan 24 lugares", "Medalla especial Copa Pioneros", "1.º: ★★ + ★", "Reclutador", `${SITE}/invitar`, "Inscribirme", unsub]) expect(m.html).toContain(s);
  });
});

describe("tu partida", () => {
  it("hora grande en México, rival, enlace a la mesa y por qué esa hora", async () => {
    const { matchTimeMail } = await import("../functions/mail/template");
    const m = matchTimeMail({ username: "Kairo", siteUrl: SITE, matchId: "abc", tournament: "Copa Pioneros", rival: "skaire", table: 2, round: 1, stage: "swiss",
      startsAt: "2026-12-20T02:00:00Z", updated: false, source: "comun", noShowMinutes: 15 });
    expect(m.subject).toBe("Tu partida: sábado, 19 de diciembre, 20:00 vs skaire");
    expect(m.html).toContain(">20:00<");
    expect(m.html).toContain("los dos marcaron");
    expect(m.html).toContain(`${SITE}/mesa/abc`);
    expect(m.text).toContain("15 minutos");
    const u = matchTimeMail({ username: "Kairo", siteUrl: SITE, matchId: "abc", tournament: "Copa", rival: "x", table: 1, round: 2, stage: "swiss",
      startsAt: "2026-12-20T02:00:00Z", updated: true, source: "base", noShowMinutes: null });
    expect(u.subject.startsWith("Cambió la hora")).toBe(true);
    expect(u.text).toContain("toca Juez");
  });
  it("el calendario generado para la función de correo es el mismo del motor", async () => {
    const gen = await import("../functions/mail/ics.js");
    const src = await import("../../packages/torneo/src/ics");
    const ev = src.matchEvent({ id: "z", sequence: 1, start: Date.UTC(2026, 11, 20, 2), bestOf: 3, tournament: "T", table: 1, round: 1, stage: "top", rival: "r", siteUrl: SITE });
    const inv = { method: "REQUEST" as const, organizer: { name: "Reta", email: "a@b.c" }, attendee: "x@y.z", stamp: 0 };
    expect(gen.buildCalendar(ev, inv)).toBe(src.buildCalendar(ev, inv));
  });
});
