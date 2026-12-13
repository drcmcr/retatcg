// Función "mail": manda los correos pendientes de public.email_outbox. La llama pg_cron cuando hay algo listo.
// Envía por SMTP de Gmail en el puerto 465 (Supabase bloquea 25 y 587). Credenciales solo como secretos de la función:
//   GMAIL_USER (retatcg.app@gmail.com) y GMAIL_APP_PASSWORD (contraseña de aplicación). Nunca en el código ni en la base.
// Cada correo se arma al enviarse con datos frescos: si ya no aplica (subió su mazo, se dio de baja, no hay torneos), se omite.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import postgres from "npm:postgres@3.4.5";
import nodemailer from "npm:nodemailer@6.9.16";
import { announceMail, checkinMail, copaInviteMail, copaPauseMail, copaStayMail, matchTimeMail, medalsNewsMail, deckReminderMail, formatChangeMail, formatText, todayMail, unplayedMail, weeklyMail, welcomeMail, type ListedTournament, type Mail, type MailTournament } from "./template.ts";
import { buildCalendar, matchEvent } from "./ics.js";

const sql = postgres(Deno.env.get("SUPABASE_DB_URL")!, { prepare: false, max: 2, idle_timeout: 20 });
const SITE = Deno.env.get("SITE_URL") ?? "https://retatcg.vercel.app";
const MAX_ATTEMPTS = 5;
const CATEGORY: Record<string, string> = { casual: "Casual", comunitario: "Comunitario", clasificatorio: "Clasificatorio", mayor: "Mayor" };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
type Row = Record<string, unknown>;

const asMailTournament = (t: Row, status = "registered"): MailTournament => ({
  name: String(t.name), code: String(t.code), startsAt: new Date(t.starts_at as string).toISOString(),
  checkinMinutes: Number(t.checkin_minutes), pace: String((t.pace as { kind?: string } | null)?.kind ?? t.pace_kind ?? "en_vivo"), status,
});

const asListed = (t: Row): ListedTournament => ({
  ...asMailTournament(t), club: (t.club as string) ?? null,
  formatText: formatText(t as { format: string; swiss_rounds: number; swiss_best_of: number; top_cut: number; top_best_of: number }),
  categoryText: CATEGORY[String(t.category)] ?? String(t.category),
  seatsTaken: Number(t.seats), capacity: Number(t.capacity), inviteOnly: Boolean(t.invite_only),
});

const LISTED_COLS = sql`t.name, t.code, t.club, t.starts_at, t.checkin_minutes, t.pace, t.format, t.swiss_rounds, t.swiss_best_of,
  t.top_cut, t.top_best_of, t.category, t.capacity, t.invite_only,
  (select count(*)::int from public.registrations g where g.tournament_id = t.id and g.status in ('registered', 'checked_in')) as seats`;

/** Arma el correo de una fila de la cola; null = ya no aplica y se omite. */
async function compose(r: Row, u: Row): Promise<{ mail: Mail; promo: boolean; unsub?: string; ics?: string } | null> {
  const uid = r.user_id as string;
  const unsub = `${SITE}/baja/${u.email_token}`;
  switch (r.kind) {
    case "bienvenida": {
      const ts = await sql`
        select t.name, t.code, t.starts_at, t.checkin_minutes, t.pace, g.status
        from public.registrations g join public.tournaments t on t.id = g.tournament_id
        where g.user_id = ${uid} and g.status in ('registered', 'checked_in', 'waitlist')
          and t.status in ('registration', 'running') and t.starts_at > now() - interval '1 hour'
        order by t.starts_at limit 3`;
      return { mail: welcomeMail({ username: String(u.username), siteUrl: SITE, tournaments: ts.map((t: Row) => asMailTournament(t, String(t.status))) }), promo: false };
    }
    case "mazo": {
      const tid = String(r.ref).split(":")[0];
      const [t] = await sql`
        select t.name, t.code, t.starts_at, t.checkin_minutes, t.pace, t.deck_policy, t.status, g.id as reg, g.status as reg_status,
          exists (select 1 from public.deck_declarations d where d.registration_id = g.id
                  and d.round = case when t.deck_policy = 'fijo' then 0 else 1 end) as has_deck
        from public.tournaments t join public.registrations g on g.tournament_id = t.id and g.user_id = ${uid}
        where t.id = ${tid}`;
      if (!t || t.has_deck || t.status !== "registration" || !["registered", "checked_in"].includes(String(t.reg_status))) return null;
      return { mail: deckReminderMail({ username: String(u.username), siteUrl: SITE, tournament: asMailTournament(t), fixedDeck: t.deck_policy === "fijo" }), promo: false };
    }
    case "checkin": {
      const [t] = await sql`
        select t.name, t.code, t.starts_at, t.checkin_minutes, t.pace, t.status, g.status as reg_status
        from public.tournaments t join public.registrations g on g.tournament_id = t.id and g.user_id = ${uid}
        where t.id = ${String(r.ref)}`;
      // Ya hizo check-in, se dio de baja o el torneo ya empezó: no sale.
      if (!t || t.status !== "registration" || t.reg_status !== "registered" || new Date(t.starts_at as string).getTime() <= Date.now()) return null;
      return { mail: checkinMail({ username: String(u.username), siteUrl: SITE, tournament: asMailTournament(t) }), promo: false };
    }
    case "mesa": {
      // Mesa sin resultado: solo si sigue esperando su respuesta.
      const [m] = await sql`
        select m.table_no, m.answers_due_at, m.status, m.a, m.b, m.answer_a, m.answer_b, r.stage, t.name, g.id as reg
        from public.matches m join public.rounds r on r.id = m.round_id join public.tournaments t on t.id = m.tournament_id
        join public.registrations g on g.id in (m.a, m.b) and g.user_id = ${uid}
        where m.id = ${String(r.ref)}`;
      if (!m || m.status !== "disputed" || !m.answers_due_at || new Date(m.answers_due_at as string).getTime() <= Date.now()) return null;
      if ((m.reg === m.a ? m.answer_a : m.answer_b) !== null) return null;
      return { mail: unplayedMail({ username: String(u.username), siteUrl: SITE, tournament: String(m.name), table: Number(m.table_no), matchId: String(r.ref),
        dueAt: new Date(m.answers_due_at as string).toISOString(), top: m.stage === "top" }), promo: false };
    }
    case "formato": {
      // Se ajustaron las rondas al empezar: datos del aviso que quedó en la bitácora.
      const [t] = await sql`
        select t.name, t.code, t.status, t.format, t.swiss_rounds, t.top_cut, t.starts_at, t.pace, a.detail
        from public.tournaments t
        join lateral (select detail from public.audit_log where tournament_id = t.id and action = 'Ajustó las rondas a los inscritos' order by id desc limit 1) a on true
        where t.id = ${String(r.ref)}`;
      if (!t || t.status !== "running") return null;
      const d = t.detail as { jugadores: number; antes: { swiss: number; top: number } };
      const pace = t.pace as { kind?: string; fixed?: boolean; windowHours?: number };
      const topRounds = t.format === "swiss_topcut" && Number(t.top_cut) >= 2 ? Math.ceil(Math.log2(Number(t.top_cut))) : 0;
      const last = pace.kind === "ventana" && pace.fixed
        ? new Date(new Date(t.starts_at as string).getTime() + (Number(t.swiss_rounds) + topRounds - 1) * (pace.windowHours ?? 24) * 3_600_000).toISOString() : null;
      const topText = t.format === "swiss_topcut" && Number(t.top_cut) !== d.antes.top ? (Number(t.top_cut) === 2 ? "el top cut pasa a una final entre los 2 primeros" : `el top cut pasa a top ${t.top_cut}`) : null;
      return { mail: formatChangeMail({ username: String(u.username), siteUrl: SITE, tournament: String(t.name), code: String(t.code), players: d.jugadores,
        fromRounds: d.antes.swiss, rounds: Number(t.swiss_rounds), topText, lastRoundAt: last }), promo: false };
    }
    case "hoy": {
      if (u.wants === false) return null;
      const ts = await sql`
        select ${LISTED_COLS} from public.tournaments t
        where t.status = 'registration' and (t.starts_at at time zone 'America/Mexico_City')::date = ${String(r.ref)}::date
          and now() < t.starts_at - make_interval(mins => t.checkin_minutes)
          and not exists (select 1 from public.registrations g where g.tournament_id = t.id and g.user_id = ${uid})
          and not exists (select 1 from public.tournament_staff s where s.tournament_id = t.id and s.user_id = ${uid})
        order by t.starts_at limit 3`;
      if (!ts.length) return null;
      return { mail: todayMail({ username: String(u.username), siteUrl: SITE, unsubscribeUrl: unsub, tournaments: ts.map(asListed) }), promo: true, unsub };
    }
    case "anuncio": {
      if (u.wants === false) return null;
      const [t] = await sql`select ${LISTED_COLS}, t.status, t.prize_list, t.event_badge from public.tournaments t where t.id = ${String(r.ref)}`;
      // Si ya empezó, se canceló o se inscribió mientras tanto, ya no sale.
      if (!t || t.status !== "registration") return null;
      const [mine] = await sql`select 1 from public.registrations g where g.tournament_id = ${String(r.ref)} and g.user_id = ${uid}`;
      if (mine) return null;
      const PLACE: Record<string, string> = { "1": "1.º", "2": "2.º", "3": "3.º", top4: "Top 4", top8: "Top 8", todos: "Todos", mencion: "Mención" };
      const prizes = ((t.prize_list ?? []) as { place: string; detail: string }[]).map((x) => `${PLACE[x.place] ?? x.place}: ${x.detail}`);
      const b = t.event_badge as { name: string; subtitle?: string | null; premium_top?: number } | null;
      return {
        mail: announceMail({ username: String(u.username), siteUrl: SITE, unsubscribeUrl: unsub, tournament: asListed(t), prizes,
          badge: b ? { name: b.name, subtitle: b.subtitle ?? null, premiumTop: b.premium_top ?? 4 } : null }),
        promo: true, unsub,
      };
    }
    case "partida": {
      // Invitación de calendario de una mesa; ref = mesa:secuencia. Si ya cambió otra vez o ya se jugó, no sale.
      const [mid, seq] = String(r.ref).split(":");
      const [m] = await sql`
        select m.id, m.table_no, m.status, m.scheduled_at, m.cal_seq, m.a, m.b, r.number, r.stage, r.best_of, t.name, t.noshow_minutes,
          (select e.data->>'origen' from public.match_events e where e.match_id = m.id and e.kind = 'hora_fijada' order by e.at desc limit 1) as origen,
          (select coalesce(p.username::text, g.guest_name) from public.registrations g left join public.profiles p on p.id = g.user_id
             where g.id in (m.a, m.b) and g.user_id is distinct from ${uid} limit 1) as rival
        from public.matches m join public.rounds r on r.id = m.round_id join public.tournaments t on t.id = m.tournament_id
        where m.id = ${mid} and exists (select 1 from public.registrations g where g.id in (m.a, m.b) and g.user_id = ${uid})`;
      if (!m || !m.scheduled_at || Number(seq) !== Number(m.cal_seq) || !["pending", "scheduled", "playing"].includes(String(m.status))) return null;
      const start = new Date(m.scheduled_at as string).getTime();
      if (start < Date.now()) return null;
      const rival = String(m.rival ?? "tu rival");
      const ev = matchEvent({ id: String(m.id), sequence: Number(m.cal_seq), start, bestOf: Number(m.best_of), tournament: String(m.name),
        table: Number(m.table_no), round: Number(m.number), stage: m.stage === "top" ? "top" : "swiss", rival, siteUrl: SITE });
      const ics = buildCalendar(ev, { method: "REQUEST", organizer: { name: "Reta", email: Deno.env.get("GMAIL_USER") ?? "retatcg.app@gmail.com" }, attendee: String(u.email), stamp: Date.now() });
      return { mail: matchTimeMail({ username: String(u.username), siteUrl: SITE, matchId: String(m.id), tournament: String(m.name), rival, table: Number(m.table_no),
        round: Number(m.number), stage: String(m.stage), startsAt: new Date(start).toISOString(), updated: Number(m.cal_seq) > 0, source: m.origen ?? null,
        noShowMinutes: m.noshow_minutes ?? null }), promo: false, ics };
    }
    case "novedad": {
      if (r.ref === "copa63-pausa") {
        // Aviso de servicio a todos los inscritos (incluidos los retirados por ausencia): no respeta la baja promocional.
        const [g] = await sql`select 1 from public.registrations g join public.tournaments t on t.id = g.tournament_id
                              where t.code = 'RETA-63' and g.user_id = ${uid} and g.status <> 'removed'`;
        if (!g) return null;
        return { mail: copaPauseMail({ username: String(u.username), siteUrl: SITE, code: "RETA-63" }), promo: false };
      }
      if (r.ref === "copa63-inscritos" || r.ref === "copa63-invitacion") {
        const [t] = await sql`
          select t.name, t.code, t.starts_at, t.checkin_minutes, t.pace, t.status, t.capacity, t.prize_list,
            (select count(*)::int from public.registrations x where x.tournament_id = t.id and x.status in ('registered', 'checked_in')) as players,
            (select count(distinct s.user_id)::int from public.push_subscriptions s join public.registrations x on x.user_id = s.user_id
               where x.tournament_id = t.id and x.status in ('registered', 'checked_in')) as with_push,
            (select g.status from public.registrations g where g.tournament_id = t.id and g.user_id = ${uid} and g.status <> 'removed' limit 1) as reg_status
          from public.tournaments t where t.code = 'RETA-63'`;
        if (!t || t.status !== "registration") return null;
        const registered = ["registered", "checked_in"].includes(String(t.reg_status));
        if (r.ref === "copa63-inscritos") {
          if (!registered) return null;
          return { mail: copaStayMail({ username: String(u.username), siteUrl: SITE, tournament: asMailTournament({ ...t, name: "la Copa Pioneros" }), players: Number(t.players), withPush: Number(t.with_push) }), promo: false };
        }
        if (u.wants === false || t.reg_status) return null;
        const PLACE: Record<string, string> = { "1": "1.º", "2": "2.º", "3": "3.º", top4: "top 4", top8: "top 8", todos: "todos", mencion: "mención" };
        const byPlace = new Map<string, string[]>();
        for (const x of (t.prize_list ?? []) as { place: string; detail: string }[]) {
          const d = x.detail.replace(/^Carta /, "").replace(/ a elección$/, "").replace("(ex)", "ex");
          byPlace.set(x.place, [...(byPlace.get(x.place) ?? []), d]);
        }
        const prizes = [...byPlace].map(([k, v]) => `${PLACE[k] ?? k}: ${v.join(" + ")}`);
        return { mail: copaInviteMail({ username: String(u.username), siteUrl: SITE, unsubscribeUrl: unsub, tournament: asMailTournament({ ...t, name: "la Copa Pioneros" }),
          players: Number(t.players), capacity: Number(t.capacity), prizes }), promo: true, unsub };
      }
      if (u.wants === false) return null;
      if (r.ref !== "medallas") return null;
      const [t] = await sql`select t.id, t.code from public.tournaments t where t.code = 'RETA-63' and t.status = 'registration'`;
      const [mine] = t ? await sql`select 1 from public.registrations g where g.tournament_id = ${t.id} and g.user_id = ${uid}
                                    and g.status in ('registered', 'checked_in', 'waitlist')` : [];
      return { mail: medalsNewsMail({ username: String(u.username), siteUrl: SITE, unsubscribeUrl: unsub,
        copa: t ? { code: String(t.code), registered: !!mine } : null }), promo: true, unsub };
    }
    case "boletin": {
      if (u.wants === false) return null;
      const ts = await sql`
        select ${LISTED_COLS} from public.tournaments t
        where t.status = 'registration' and t.starts_at > now() and t.starts_at <= now() + interval '7 days'
        order by t.starts_at limit 6`;
      if (!ts.length) return null;
      return { mail: weeklyMail({ username: String(u.username), siteUrl: SITE, unsubscribeUrl: unsub, tournaments: ts.map(asListed) }), promo: true, unsub };
    }
  }
  return null;
}

Deno.serve(async () => {
  const user = Deno.env.get("GMAIL_USER");
  const pass = Deno.env.get("GMAIL_APP_PASSWORD");
  // Sin credenciales no se toca la cola: los correos esperan a que se configuren.
  if (!user || !pass) return json({ ok: false, error: "Faltan GMAIL_USER y GMAIL_APP_PASSWORD." });

  const transport = nodemailer.createTransport({ host: "smtp.gmail.com", port: 465, secure: true, auth: { user, pass }, pool: true, maxConnections: 1 });
  const rows = await sql`
    update public.email_outbox set attempts = attempts + 1, send_after = now() + interval '10 minutes'
    where id in (select id from public.email_outbox where status = 'pending' and send_after <= now()
                 order by (kind not in ('checkin', 'mesa')), (kind = 'boletin'), id limit 25 for update skip locked)
    returning id, user_id, kind, ref, attempts`;
  let sent = 0, failed = 0, skipped = 0;
  for (const r of rows) {
    try {
      const [u] = await sql`
        select u.email, p.username, pp.email_token, (pp.notify->>'correos')::boolean is distinct from false as wants
        from auth.users u join public.profiles p on p.id = u.id left join public.profile_private pp on pp.user_id = u.id
        where u.id = ${r.user_id} and p.deleting_at is null`;
      const c = u?.email ? await compose(r, u) : null;
      if (!c) { skipped++; await sql`update public.email_outbox set status = 'skipped', last_error = 'ya no aplica' where id = ${r.id}`; continue; }
      await transport.sendMail({
        from: { name: "Reta", address: user }, replyTo: user, to: u.email,
        subject: c.mail.subject, html: c.mail.html, text: c.mail.text,
        // Invitación de calendario: Gmail, Apple Mail y Outlook la muestran para agregarla (y la actualizan con el mismo UID).
        ...(c.ics ? { icalEvent: { method: "REQUEST", filename: "partida.ics", content: c.ics } } : {}),
        headers: {
          "X-Entity-Ref-ID": `reta-${r.kind}-${r.id}`,
          // Baja en un toque desde el propio Gmail/Apple Mail (POST a la app, sin abrir nada).
          ...(c.promo ? { "List-Unsubscribe": `<${SITE}/api/baja/${u.email_token}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" } : {}),
        },
      });
      await sql`update public.email_outbox set status = 'sent', sent_at = now(), last_error = null where id = ${r.id}`;
      sent++;
    } catch (e) {
      failed++;
      const msg = (e instanceof Error ? e.message : String(e)).slice(0, 300);
      console.error(`[mail] ${r.id}: ${msg}`);
      await sql`update public.email_outbox set last_error = ${msg},
        status = case when attempts >= ${MAX_ATTEMPTS} then 'failed' else status end where id = ${r.id}`;
    }
  }
  transport.close();
  return json({ ok: true, sent, failed, skipped, pending: rows.length });
});
