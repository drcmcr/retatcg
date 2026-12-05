// Simulación de punta a punta con la configuración real de "Reta Uno: Copa Pioneros" (RETA-63):
// comunitario, ritmo por ventana de 24 h, suizo 4 rondas Bo1 + top 4 Bo3, mazo libre sin registro con
// carta prohibida (se hace valer con reportes), premios escalonados y la insignia exclusiva Cumbre.
// Base local aparte (reta_copa), cuentas falsas; cada acción la hace quien corresponde con su sesión
// (rol authenticated + RLS) y el motor es el mismo código de la función "core". El reloj se adelanta
// moviendo las marcas de tiempo. Jugadores: SIM_N (14 por omisión).
import postgres from "postgres";
import { execSync } from "node:child_process";
import { readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { nextRound, tick } from "../functions/core/logic";

const HOST = process.env.PGHOST ?? "/tmp";
const PORT = process.env.PGPORT ?? "54329";
const N = Number(process.env.SIM_N ?? 14);
const DB = `reta_copa_${N}`;
const root = join(__dirname, "..");
const LOG = process.env.SIM_LOG ?? `/tmp/copa-${N}.json`;
/** Con la configuración completa (14+) se prueban todos los casos de la ronda 1; con pocos, solo el flujo. */
const FULL = N >= 14;

let sql: postgres.Sql;
const log: { paso: string; detalle?: unknown }[] = [];
const checks: { ok: boolean; area: string; prueba: string; detalle?: unknown }[] = [];
const hallazgos: { area: string; hallazgo: string; detalle?: unknown }[] = [];
const tiempos: { accion: string; ms: number }[] = [];
let area = "";
const step = (paso: string, detalle?: unknown) => log.push({ paso, detalle });
const check = (prueba: string, ok: boolean, detalle?: unknown) => checks.push({ ok, area, prueba, detalle });
/** Algo que no es un error de código pero conviene revisar (texto, experiencia, riesgo operativo). */
const note = (hallazgo: string, detalle?: unknown) => hallazgos.push({ area, hallazgo, detalle });

let seed = 20261211 + N;
const rnd = () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

function psql(args: string) { execSync(`psql -h ${HOST} -p ${PORT} -U postgres -v ON_ERROR_STOP=1 -q ${args}`, { stdio: "pipe" }); }

beforeAll(() => {
  psql(`-d postgres -c "drop database if exists ${DB}" -c "create database ${DB}"`);
  psql(`-d ${DB} -f ${join(root, "tests/00_supabase_stub.sql")}`);
  for (const f of readdirSync(join(root, "migrations")).sort()) psql(`-d ${DB} -f ${join(root, "migrations", f)}`);
  sql = postgres({ host: HOST, port: Number(PORT), user: "postgres", database: DB, onnotice: () => {} });
});
afterAll(async () => {
  writeFileSync(LOG, JSON.stringify({ jugadores: N, resumen: { pruebas: checks.length, fallidas: checks.filter((c) => !c.ok).length, hallazgos: hallazgos.length }, fallidas: checks.filter((c) => !c.ok), hallazgos, tiempos, checks, log }, null, 2));
  await sql?.end();
});

async function as<T>(uid: string, fn: (tx: postgres.TransactionSql) => Promise<T>): Promise<T> {
  return sql.begin(async (tx) => {
    await tx`select set_config('request.jwt.claim.sub', ${uid}, true), set_config('request.jwt.claim.role', 'authenticated', true)`;
    await tx`set local role authenticated`;
    return fn(tx);
  }) as Promise<T>;
}
async function tryAs(uid: string, fn: (tx: postgres.TransactionSql) => Promise<unknown>): Promise<string | null> {
  try { await as(uid, fn); return null; } catch (e) { return (e as Error).message; }
}
async function timed<T>(accion: string, fn: () => Promise<T>): Promise<T> {
  const t0 = performance.now();
  try { return await fn(); } finally { tiempos.push({ accion, ms: Math.round(performance.now() - t0) }); }
}

const BASE = [
  "kairo_mx", "lunaverde", "dr.voltio", "maremoto22", "tita.cards", "elchavo_tcg", "nebula.mx", "pancho_rayo",
  "brisa_gg", "zurdo.mx", "coral_tcg", "ixchel_07", "rex.bajio", "mictlan99", "sol.pocket", "toto_dragon",
  "neza_ace", "lalo.combo", "frida_tcg", "chilango.ex", "jaguar.gg", "tlaloc_mx", "nahual77", "xolo.pocket",
  "cenote_ex", "huitzi_tcg", "obsidiana", "maguey_gg", "pochteca", "temazcal", "copal.mx", "zempo_ex", "ajolote",
];
const PLAYERS = BASE.slice(0, N);
const fakeFriendId = () => String(1 + Math.floor(rnd() * 9)) + Array.from({ length: 15 }, () => Math.floor(rnd() * 10)).join("");
const users = new Map<string, string>();
const friendIds = new Set<string>();
const skill = new Map<string, number>();
const name = (id: string | null) => (id ? [...users].find(([, v]) => v === id)?.[0] ?? id : "—");

async function newUser(username: string, birth: string) {
  const [u] = await sql`insert into auth.users (email) values (${username.replace(/\./g, "") + "@simulacion.invalid"}) returning id`;
  const fid = fakeFriendId();
  friendIds.add(fid);
  await as(u!.id, (tx) => tx`select public.complete_onboarding(${username}, ${birth}::date, ${username.slice(0, 12)}, ${fid}, 'America/Mexico_City')`);
  users.set(username, u!.id);
  return u!.id as string;
}
const notes = (uid: string, like: string) => sql`select title, body from public.notifications where user_id = ${uid} and (title like ${like} or body like ${like}) order by id`;

it(`simula la Copa Pioneros con ${N} jugadores`, { timeout: 900_000 }, async () => {
  // ───────────── 1. Cuentas y torneo con la configuración real ─────────────
  area = "Crear torneo";
  const org = await newUser("elesh.sim", "1990-03-14");
  await sql`insert into public.platform_roles (user_id, role) values (${org}, 'superadmin'), (${org}, 'organizer')`;
  for (const p of PLAYERS) {
    const id = await newUser(p, `${1985 + Math.floor(rnd() * 20)}-0${1 + Math.floor(rnd() * 9)}-1${Math.floor(rnd() * 9)}`);
    skill.set(id, 0.3 + rnd() * 0.7);
  }
  const startsAt = new Date(Date.now() + 6 * 86_400_000).toISOString();
  const config = {
    name: "Reta Uno: Copa Pioneros", category: "comunitario", format: "swiss_topcut",
    swiss_rounds: 4, top_cut: 4, swiss_best_of: 1, top_best_of: 3,
    pace: { kind: "ventana", windowHours: 24, fixed: true },
    deck_policy: "libre", restrictions: { bannedCards: ["Darkrai (Malsueño)"], reportOnly: true },
    capacity: 32, checkin_minutes: 30, min_rank: 0, starts_at: startsAt, auto_advance: true, prize_hours: 48, priority_hours: 0, auto_rounds: true,
    prize_list: [
      { kind: "carta", place: "1", choice: "libre", detail: "Carta ★★ a elección" },
      { kind: "carta", place: "1", choice: "libre", detail: "Carta ★ a elección" },
      { kind: "carta", place: "2", choice: "libre", detail: "Carta ★ a elección" },
      { kind: "carta", place: "top4", choice: "libre", detail: "Carta ◆◆◆◆ (ex) a elección" },
    ],
    prizes: "Por intercambio en Pocket dentro de las 48 h siguientes al torneo.",
    event_badge: { name: "Copa Pioneros", design: "cumbre", subtitle: "Reta Uno · diciembre 2026", premium_top: 4 },
    notes: "Una ronda por día: tienes 24 horas para acordar y jugar cada encuentro con tu rival.",
  };
  const [{ id: tid }] = await timed("Crear torneo", () => as(org, (tx) => tx`select public.create_tournament(${sql.json(config)}) as id`));
  await as(org, (tx) => tx`select public.publish_tournament(${tid})`);
  const [t0] = await sql`select * from public.tournaments where id = ${tid}`;
  check("Publicado con inscripción abierta", t0!.status === "registration", t0!.status);
  check("Guarda ventana de 24 h a hora fija, Bo1 en suizo y Bo3 en top", t0!.pace.kind === "ventana" && t0!.pace.windowHours === 24 && t0!.pace.fixed === true && t0!.swiss_best_of === 1 && t0!.top_best_of === 3);
  check("Guarda mazo sin registro con Darkrai prohibido", t0!.restrictions.reportOnly === true && t0!.restrictions.bannedCards[0] === "Darkrai (Malsueño)");
  step("Torneo creado", { codigo: t0!.code, inicio: startsAt });

  // ───────────── 2. Inscripción ─────────────
  area = "Inscripción";
  for (const p of PLAYERS) await timed("Inscribirse", () => as(users.get(p)!, (tx) => tx`select public.register(${tid})`));
  const regCount = (await sql`select count(*)::int n from public.registrations where tournament_id = ${tid} and status = 'registered'`)[0]!.n;
  check(`${N} inscritos con lugar`, regCount === N, regCount);
  const deck = await tryAs(users.get(PLAYERS[0]!)!, (tx) => tx`select public.declare_deck(${tid}, 1, 'Cualquiera', null)`);
  check("Sin registro de mazo: declarar mazo se rechaza", !!deck && /no pide declarar/.test(deck), deck);

  // ───────────── 3. Avisos antes de empezar ─────────────
  area = "Avisos antes de empezar";
  await sql`update public.tournaments set starts_at = now() + interval '20 hours' where id = ${tid}`;
  await sql`select public._tournament_reminders()`;
  const r24 = await notes(users.get(PLAYERS[0]!)!, "%Copa Pioneros%");
  const remind = r24.filter((x) => /Mañana|Hoy|empieza/i.test(x.title));
  if (remind.length === 0) note("Por ventana no hay recordatorio previo para los inscritos: a quien se inscribió días antes nadie le avisa que el viernes empieza.", r24.map((x) => x.title));
  check("Los inscritos reciben recordatorio antes de que empiece", remind.length >= 1, r24.map((x) => x.title));
  const ck = await sql`select public._checkin_mails(now() + interval '19 hours 40 minutes') as n`;
  check("Por ventana no se manda correo de check-in", ck[0]!.n === 0, ck[0]!.n);
  await sql`update public.tournaments set starts_at = now() + interval '10 minutes' where id = ${tid}`;
  await sql`select public._start_reminders()`;
  const soon = await notes(org, "En 15 minutos%");
  if (soon.some((x) => /toca tocar Empezar|toca Empezar/.test(x.body))) note("Por ventana el torneo empieza solo, pero el aviso al staff dice que hay que tocar Empezar.", soon[0]?.body);
  check("El aviso de inicio al staff no pide tocar Empezar en un torneo que empieza solo", !soon.some((x) => /Empezar/.test(x.body)), soon.map((x) => x.body));

  // ───────────── 4. Arranque automático ─────────────
  area = "Arranque";
  await sql`update public.tournaments set starts_at = now() - interval '1 minute' where id = ${tid}`;
  const rep0 = await timed("Tick: arranque automático", () => tick(sql));
  const [t1] = await sql`select * from public.tournaments where id = ${tid}`;
  step("Arranque", rep0);
  check("A la hora de inicio el torneo empieza solo", t1!.status === "running" && t1!.current_round === 1, { estado: t1!.status, rep0 });
  const playing = (await sql`select count(*)::int n from public.registrations where tournament_id = ${tid} and status = 'checked_in'`)[0]!.n;
  check("Todos los inscritos entran sin check-in (ventana)", playing === N, playing);
  // Ajuste a los inscritos: con 8 o menos baja a 3 rondas (2 con 3 jugadores) y el top cut a lo que se pueda.
  const expRounds = N <= 3 ? N - 1 : N <= 8 ? 3 : 4;
  const expTop = N >= 4 ? 4 : 2;
  check(`Rondas ajustadas a los inscritos (${expRounds} rondas, top ${expTop})`, t1!.swiss_rounds === expRounds && t1!.top_cut === expTop, { rondas: t1!.swiss_rounds, top: t1!.top_cut });
  const adjNotes = (await sql`select count(*)::int n from public.notifications where title like ${`% se juega a %`} and user_id <> ${org}`)[0]!.n;
  const adjMails = (await sql`select count(*)::int n from public.email_outbox where kind = 'formato' and ref = ${tid}`)[0]!.n;
  if (expRounds < 4) {
    check("Todos reciben aviso y correo del cambio de rondas", adjNotes === N && adjMails === N, { avisos: adjNotes, correos: adjMails });
    check("El staff también recibe el aviso", (await notes(org, "% se juega a %")).length === 1);
    step("Aviso de ajuste", (await sql`select title, body from public.notifications where title like '% se juega a %' limit 1`)[0]);
  } else check("Sin ajuste no hay aviso de cambio", adjNotes === 0 && adjMails === 0, { adjNotes, adjMails });
  const [r1] = await sql`select * from public.rounds where tournament_id = ${tid} and number = 1`;
  const hours = (Date.parse(r1!.ends_at) - Date.parse(t1!.starts_at)) / 3_600_000;
  check("La ronda 1 cierra a la misma hora del día siguiente (24 h desde el inicio)", Math.abs(hours - 24) < 0.001, hours);
  const r1n = await sql`select title, body from public.notifications where title like 'Ronda 1:%'`;
  check("Cada jugador recibe aviso de su mesa", r1n.length === N, r1n.length);
  if (!r1n.some((x) => /24|plazo|hasta|antes de/i.test(x.body ?? ""))) note("El aviso de mesa no dice hasta cuándo hay para jugar (plazo de la ronda).", r1n[0]);
  check("El aviso de mesa dice hasta cuándo hay para jugar", r1n.some((x) => /24|plazo|hasta|antes de/i.test(x.body ?? "")), r1n[0]);

  // ───────────── 5. Rondas ─────────────
  const regRows = await sql`select id, user_id from public.registrations where tournament_id = ${tid}`;
  const regUser = new Map(regRows.map((r) => [r.id as string, r.user_id as string]));
  const regOf = new Map(regRows.map((r) => [r.user_id as string, r.id as string]));
  const who = (reg: string | null) => (reg ? name(regUser.get(reg)!) : "BYE");
  const opponents = new Map<string, Set<string>>();
  let expelled = "";
  const droppedR1: string[] = [];

  async function play(m: postgres.Row, bestOf: number, schedule = true) {
    const ua = regUser.get(m.a)!, ub = regUser.get(m.b)!;
    if (schedule) {
      await as(ua, (tx) => tx`select public.propose_time(${m.id}, now())`);
      await as(ub, (tx) => tx`select public.accept_time(${m.id})`);
    }
    await as(ua, (tx) => tx`select public.table_checkin(${m.id})`);
    await as(ub, (tx) => tx`select public.table_checkin(${m.id})`);
    const win = Math.ceil(bestOf / 2);
    let ga = 0, gb = 0;
    while (ga < win && gb < win) { if (rnd() < skill.get(ua)! / (skill.get(ua)! + skill.get(ub)!)) ga++; else gb++; }
    await timed("Reportar", () => as(ua, (tx) => tx`select public.report_result(${m.id}, ${ga}, ${gb}, 0)`));
    await timed("Confirmar", () => as(ub, (tx) => tx`select public.confirm_result(${m.id})`));
    return [ga, gb] as const;
  }
  const expire = (roundId: string) => sql`update public.rounds set ends_at = now() - interval '1 minute' where id = ${roundId}`;
  /** Mesas que llegan al cierre sin resultado con los dos activos, y qué responden. */
  type Mode = "nadie" | "uno" | "contradiccion";
  const UNPLAYED: Record<string, { i: number; mode: Mode }> = FULL ? { "1": { i: 5, mode: "nadie" }, "2": { i: 1, mode: "uno" }, "3": { i: 0, mode: "contradiccion" }, "5": { i: 1, mode: "nadie" } } : {};
  const bothActive = async (m: postgres.Row) => {
    await as(regUser.get(m.a)!, (tx) => tx`select public.propose_time(${m.id}, now())`);
    await as(regUser.get(m.b)!, (tx) => tx`select public.accept_time(${m.id})`);
    await as(regUser.get(m.a)!, (tx) => tx`select public.table_checkin(${m.id})`);
    await as(regUser.get(m.b)!, (tx) => tx`select public.table_checkin(${m.id})`);
  };

  for (let guard = 0; guard < 12; guard++) {
    const [t] = await sql`select * from public.tournaments where id = ${tid}`;
    if (t!.status === "finished") break;
    const [round] = await sql`select * from public.rounds where tournament_id = ${tid} and number = ${t!.current_round}`;
    const n = round!.number as number;
    area = `Ronda ${n}${round!.stage === "top" ? " (top)" : ""}`;
    const ms = await sql`select * from public.matches where round_id = ${round!.id} order by table_no`;
    const lines: string[] = [];
    let waitDeadline = false;
    let unplayed: { m: postgres.Row; mode: Mode } | null = null;
    let lateReport: postgres.Row | null = null;

    for (const [i, m] of ms.entries()) {
      if (!m.b) { lines.push(`Mesa ${m.table_no}: ${who(m.a)} (bye)`); continue; }
      if (round!.stage === "swiss") {
        if (opponents.get(m.a)?.has(m.b)) { check("Sin revancha en suizo", false, `${who(m.a)} vs ${who(m.b)}`); note("Revancha en suizo (pocos jugadores para 4 rondas).", `${who(m.a)} vs ${who(m.b)}`); }
        opponents.set(m.a, (opponents.get(m.a) ?? new Set()).add(m.b));
        opponents.set(m.b, (opponents.get(m.b) ?? new Set()).add(m.a));
      }
      const ua = regUser.get(m.a)!, ub = regUser.get(m.b)!;

      if (n === 1 && FULL) {
        // Mesa 1: horario fuera del plazo y en el pasado.
        if (i === 0) {
          const past = await tryAs(ua, (tx) => tx`select public.propose_time(${m.id}, now() - interval '3 hours')`);
          const late = await tryAs(ua, (tx) => tx`select public.propose_time(${m.id}, now() + interval '30 hours')`);
          if (!past || !late) note("Se puede proponer un horario en el pasado o después del cierre de la ronda.", { pasado: past, despuesDelCierre: late });
          check("No deja proponer horario en el pasado ni después del cierre", !!past && !!late, { past, late });
          const [ga, gb] = await play(m, round!.best_of);
          lines.push(`Mesa ${m.table_no}: ${who(m.a)} ${ga}-${gb} ${who(m.b)} (agendada)`);
          continue;
        }
        // Mesa 2: el rival no confirma → se confirma solo a los 60 min.
        if (i === 1) {
          await as(ua, (tx) => tx`select public.report_result(${m.id}, 1, 0, 0)`);
          await sql`update public.matches set reported_at = now() - interval '30 minutes' where id = ${m.id}`;
          await sql`select public._auto_confirm()`;
          const [x1] = await sql`select status from public.matches where id = ${m.id}`;
          check("Por ventana no se autoconfirma antes de 60 min", x1!.status === "reported", x1!.status);
          await sql`update public.matches set reported_at = now() - interval '61 minutes' where id = ${m.id}`;
          await sql`select public._auto_confirm()`;
          const [x2] = await sql`select status, confirmed_how from public.matches where id = ${m.id}`;
          check("Sin respuesta, el reporte se confirma solo a los 60 min", x2!.status === "confirmed" && x2!.confirmed_how === "auto", x2);
          lines.push(`Mesa ${m.table_no}: ${who(m.a)} 1-0 ${who(m.b)} (confirmación automática)`);
          continue;
        }
        // Mesa 3: B denuncia que A jugó Darkrai → el juez le da la mesa a B y expulsa a A.
        if (i === 2) {
          await as(ua, (tx) => tx`select public.table_checkin(${m.id})`);
          await as(ub, (tx) => tx`select public.table_checkin(${m.id})`);
          await as(ua, (tx) => tx`select public.report_result(${m.id}, 1, 0, 0)`);
          const motive = await tryAs(ub, (tx) => tx`select public.call_judge(${m.id}, 'carta_prohibida')`);
          const [cs] = await sql`select id, kind from public.cases where match_id = ${m.id} order by id desc limit 1`;
          if (cs?.kind !== "carta_prohibida") note("Al llamar al juez no hay motivo 'Carta prohibida': queda como 'juez' genérico y el staff no sabe de qué se trata hasta leer.", cs?.kind);
          check("Llamar juez con motivo 'carta prohibida' queda registrado así", motive === null && cs?.kind === "carta_prohibida", { motive, kind: cs?.kind });
          const caseId = cs!.id as number;
          await as(ub, (tx) => tx`select public.case_reply(${caseId}, 'envio_captura', ${`${tid}/${ub}/darkrai.jpg`})`);
          // Lo que hoy puede hacer el juez desde el caso: poner resultado, sanción y (aparte) quitarlo en Inscritos.
          const exp = await tryAs(org, (tx) => tx`select public.staff_expel(${m.a}, ${caseId}, 'Jugó Darkrai (Malsueño), carta prohibida.')`);
          if (exp) {
            note("No hay acción de 'Expulsar del torneo': el juez tiene que poner el resultado, aplicar una sanción y luego ir a Inscritos a quitarlo (3 pasos en 2 pantallas). La sanción 'expulsión' existe en la base pero no aparece en el menú.", exp);
            await as(org, (tx) => tx`select public.staff_set_result(${m.id}, 0, 1, 0, false, 'Jugó carta prohibida: gana el rival')`);
            await as(org, (tx) => tx`select public.add_sanction(${ua}, ${tid}, 'perdida_encuentro', 'Jugó Darkrai (Malsueño)', -20, 0)`);
            await as(org, (tx) => tx`select public.staff_registration(${m.a}, 'remove')`);
            await tryAs(org, (tx) => tx`select public.resolve_case(${caseId}, 'Expulsado por jugar carta prohibida')`);
          }
          check("Expulsar en un solo paso desde el caso", exp === null, exp);
          const [mm] = await sql`select status, winner from public.matches where id = ${m.id}`;
          const [rg] = await sql`select status from public.registrations where id = ${m.a}`;
          const [cs2] = await sql`select status from public.cases where id = ${caseId}`;
          check("La mesa queda para el denunciante", mm!.status === "confirmed" && mm!.winner === m.b, mm);
          check("El expulsado sale del torneo", rg!.status === "dropped", rg!.status);
          check("El caso queda resuelto", cs2!.status === "resolved", cs2!.status);
          const told = await sql`select title, body from public.notifications where user_id = ${ua} order by id desc limit 4`;
          check("El expulsado recibe aviso de que salió del torneo", told.some((x) => /Saliste|expuls/i.test(`${x.title} ${x.body}`)), told);
          expelled = who(m.a);
          lines.push(`Mesa ${m.table_no}: ${who(m.a)} expulsado por carta prohibida; gana ${who(m.b)}`);
          continue;
        }
        // Mesa 4: A marca disponibilidad, B nunca aparece → al cierre gana A y B sale.
        if (i === 3) {
          await as(ua, (tx) => tx`select public.set_availability(${m.id}, ${sql.array([new Date(Date.now() + 3_600_000 * 2).toISOString()])}::timestamptz[])`);
          check("El rival se entera de que marcaron horarios", (await notes(ub, "Tu rival marcó cuándo%")).length === 1);
          droppedR1.push(who(m.b));
          lines.push(`Mesa ${m.table_no}: ${who(m.a)} activo, ${who(m.b)} nunca aparece`);
          waitDeadline = true;
          continue;
        }
        // Mesa 5: ninguno hace nada → derrota para los dos.
        if (i === 4) {
          droppedR1.push(who(m.a), who(m.b));
          lines.push(`Mesa ${m.table_no}: nadie se presenta`);
          waitDeadline = true;
          continue;
        }
        // Mesa 6: la de la tabla UNPLAYED (más abajo).
        // Mesa 7: reporte 20 min antes del cierre que el rival no alcanza a confirmar.
        if (i === 6) {
          lateReport = m;
          lines.push(`Mesa ${m.table_no}: ${who(m.a)} reporta 1-0 justo antes del cierre`);
          waitDeadline = true;
          continue;
        }
      }
      // Mesa que llega al cierre sin resultado con los dos activos.
      const sc = UNPLAYED[String(n)];
      if (sc && sc.i === i && (round!.stage === "swiss" || ms.length > 1)) {
        await bothActive(m);
        unplayed = { m, mode: sc.mode };
        lines.push(`Mesa ${m.table_no}: llegan los dos y no reportan (${sc.mode})`);
        waitDeadline = true;
        continue;
      }
      // Ronda 2: el organizador extiende una mesa y manda recordatorio.
      if (n === 2 && i === 0 && FULL) {
        await as(org, (tx) => tx`select public.staff_match(${m.id}, 'recordar')`);
        await as(org, (tx) => tx`select public.staff_match(${m.id}, 'extender', 12)`);
        const over = await tryAs(org, (tx) => tx`select public.staff_match(${m.id}, 'extender', 13)`);
        check("La extensión no pasa de 24 h", !!over && /24 horas/.test(over), over);
        // Avisos de plazo: menos de 6 h para el cierre (con la extensión de 12 h, cuenta desde el cierre extendido).
        await sql`update public.rounds set ends_at = now() - interval '7 hours' where id = ${round!.id}`;
        const rem = await sql`select public._window_reminders() as n`;
        const got = await notes(ua, "Quedan menos de 6 h%");
        check("Aviso de 'quedan menos de 6 h' a la mesa sin jugar", rem[0]!.n >= 1 && got.length === 1, { n: rem[0]!.n, got });
        await sql`select public._window_reminders()`;
        check("El aviso de plazo no se repite", (await notes(ua, "Quedan menos de 6 h%")).length === 1);
        await sql`update public.rounds set ends_at = now() + interval '20 hours' where id = ${round!.id}`;
        // Hora acordada: aviso 15 min antes.
        await as(ub, (tx) => tx`select public.propose_time(${m.id}, now() + interval '10 minutes')`);
        await as(ua, (tx) => tx`select public.accept_time(${m.id})`);
        await sql`select public._window_reminders()`;
        check("Aviso 15 min antes de la hora acordada", (await notes(ua, "Tu partida es a las%")).length === 1);
      }
      if (round!.stage === "top" && i === 0) {
        await as(ua, (tx) => tx`select public.table_checkin(${m.id})`);
        await as(ub, (tx) => tx`select public.table_checkin(${m.id})`);
        const tie = await tryAs(ua, (tx) => tx`select public.report_result(${m.id}, 1, 1, 0)`);
        check("En top no se acepta empate", !!tie, tie);
        const short = await tryAs(ua, (tx) => tx`select public.report_result(${m.id}, 1, 0, 0)`);
        check("En top Bo3 hay que ganar 2 partidas", !!short, short);
      }
      const [ga, gb] = await play(m, round!.best_of, !(round!.stage === "top" && i === 0) && rnd() < 0.5);
      lines.push(`Mesa ${m.table_no}: ${who(m.a)} ${ga}-${gb} ${who(m.b)}`);
    }

    if (waitDeadline) {
      // Ronda 1 completa: el reporte tardío llega 20 min antes del cierre; luego vence el plazo.
      if (lateReport) {
        await sql`update public.rounds set ends_at = now() + interval '20 minutes' where id = ${round!.id}`;
        await as(regUser.get(lateReport.a)!, (tx) => tx`select public.report_result(${lateReport!.id}, 1, 0, 0)`);
      }
      await expire(round!.id);
      const rep = await timed(`Tick: cierre de plazo R${n}`, () => tick(sql));
      step(`Cierre de plazo R${n}`, rep);
      const states = await sql`select table_no, status, confirmed_how, double_loss, winner, a, b from public.matches where round_id = ${round!.id} order by table_no`;
      step(`Mesas al cierre R${n}`, states.map((s) => ({ mesa: s.table_no, estado: s.status, como: s.confirmed_how, doble: s.double_loss, gana: who(s.winner) })));
      if (n === 1) {
        const absentT = states[3]!, nobodyT = states[4]!, lateT = states[6]!;
        check("Activo contra ausente: gana el activo por plazo", absentT.status === "confirmed" && absentT.winner === absentT.a && absentT.confirmed_how === "plazo", absentT);
        check("Nadie activo: derrota para los dos", nobodyT.status === "confirmed" && nobodyT.double_loss === true, nobodyT);
        if (lateT.status !== "confirmed" || lateT.winner !== lateT.a) note("Un reporte hecho poco antes del cierre que el rival no alcanzó a confirmar se ignora al vencer el plazo.", lateT);
        check("Un reporte pendiente al cierre se respeta (gana quien reportó)", lateT.status === "confirmed" && lateT.winner === lateT.a, { estado: lateT.status, como: lateT.confirmed_how, gana: who(lateT.winner), doble: lateT.double_loss });
        for (const p of droppedR1) {
          const [g] = await sql`select status from public.registrations where id = ${regOf.get(users.get(p)!)}`;
          check(`${p} (ausente) sale del torneo`, g!.status === "dropped", g!.status);
        }
      }
      if (unplayed) {
        const um = unplayed.m;
        const ua = regUser.get(um.a)!, ub = regUser.get(um.b)!;
        const [w] = await sql`select status, answers_due_at from public.matches where id = ${um.id}`;
        check("Los dos activos sin resultado: la mesa espera respuestas 1 h", w!.status === "disputed" && !!w!.answers_due_at && Math.abs(Date.parse(w!.answers_due_at) - Date.now() - 3_600_000) < 120_000, w);
        check("Los dos reciben aviso de 'mesa sin resultado'", (await notes(ua, `Tu mesa ${um.table_no} quedó sin resultado%`)).length >= 1 && (await notes(ub, `Tu mesa ${um.table_no} quedó sin resultado%`)).length >= 1);
        check("Y correo a los dos", (await sql`select count(*)::int n from public.email_outbox where kind = 'mesa' and ref = ${um.id}`)[0]!.n === 2);
        const [still] = await sql`select current_round from public.tournaments where id = ${tid}`;
        check("Mientras esperan respuesta, la ronda no avanza", still!.current_round === n, still!.current_round);
        const early = await tryAs(ua, (tx) => tx`select public.report_result(${um.id}, 1, 0, 0)`);
        check("Durante la espera no se reporta por la vía normal", !!early, early);
        if (unplayed.mode === "uno") {
          await as(ua, (tx) => tx`select public.answer_unplayed(${um.id}, 'gane')`);
          check("Al rival le avisan que ya respondieron", (await notes(ub, "Tu rival ya respondió%")).length >= 1);
          const twice = await tryAs(ua, (tx) => tx`select public.answer_unplayed(${um.id}, 'perdi')`);
          check("No se puede cambiar la respuesta", !!twice && /Ya respondiste/.test(twice), twice);
        }
        if (unplayed.mode === "contradiccion") {
          await as(ua, (tx) => tx`select public.answer_unplayed(${um.id}, 'gane')`);
          await as(ub, (tx) => tx`select public.answer_unplayed(${um.id}, 'gane')`);
        } else {
          await tick(sql);
          const [x] = await sql`select status from public.matches where id = ${um.id}`;
          check("No se resuelve antes de la hora límite si falta una respuesta", x!.status === "disputed", x!.status);
          await sql`update public.matches set answers_due_at = now() - interval '1 minute' where id = ${um.id}`;
          const late = await tryAs(ub, (tx) => tx`select public.answer_unplayed(${um.id}, 'gane')`);
          check("Pasada la hora ya no se puede responder", !!late && /Ya pasó la hora/.test(late), late);
        }
        await tick(sql);
        const [r2] = await sql`select status, winner, double_loss, confirmed_how, games_a, games_b from public.matches where id = ${um.id}`;
        const [cs] = await sql`select status from public.cases where match_id = ${um.id} and kind = 'plazo' order by id desc limit 1`;
        if (unplayed.mode === "nadie" && round!.stage === "swiss") check("Suizo sin respuesta: empate", r2!.status === "confirmed" && r2!.winner === null && !r2!.double_loss && cs!.status === "resolved", { r2, caso: cs?.status });
        if (unplayed.mode === "nadie" && round!.stage === "top") {
          // En la primera ronda del top, el lado A de cada mesa es el mejor sembrado (1 vs 4, 2 vs 3).
          check("Top sin respuesta: pasa el mejor sembrado (no hay empate)", r2!.status === "confirmed" && r2!.winner === um.a, { r2, mejor: who(um.a) });
        }
        if (unplayed.mode === "uno") check("Respondió uno: cuenta lo que dijo", r2!.status === "confirmed" && r2!.winner === um.a && cs!.status === "resolved", { r2, caso: cs?.status });
        if (unplayed.mode === "contradiccion") {
          check("Se contradicen: empate provisional y el caso queda en revisión", r2!.status === "confirmed" && r2!.winner === null && cs!.status === "review", { r2, caso: cs?.status });
          check("El staff recibe aviso de revisión", (await notes(org, `Revisión: mesa ${um.table_no}%`)).length === 1);
        }
        check("Los dos reciben aviso de cómo se resolvió", (await notes(ua, `Se resolvió tu mesa ${um.table_no}%`)).length >= 1);
      }
      const pend = await sql`select id, a, b, status from public.matches where round_id = ${round!.id} and status <> 'confirmed'`;
      for (const p of pend) await as(org, (tx) => tx`select public.staff_set_result(${p.id}, 1, 0, 0, false, 'Resultado puesto por el juez')`);
      const rep2 = await tick(sql);
      step(`Tras el juez R${n}`, rep2);
    }
    {
      // Hora fija: aunque todas terminen, la siguiente ronda sale hasta el cierre.
      const [c0] = await sql`select current_round, status from public.tournaments where id = ${tid}`;
      if (c0!.status === "running" && c0!.current_round === n) {
        const open = (await sql`select count(*)::int n from public.matches where round_id = ${round!.id} and status <> 'confirmed'`)[0]!.n;
        if (open === 0) {
          await tick(sql);
          const [c1] = await sql`select current_round from public.tournaments where id = ${tid}`;
          check("Con hora fija no se adelanta la siguiente ronda", c1!.current_round === n, c1!.current_round);
          const staffEarly = await tryAs(org, () => nextRound(sql, tid, org).then(() => undefined));
          check("El staff tampoco puede adelantarla", !!staffEarly && /hora fija/.test(staffEarly), staffEarly);
          await expire(round!.id);
          const rep = await timed(`Tick: avance R${n} al cierre`, () => tick(sql));
          step(`Avance R${n}`, rep);
        }
      }
    }
    const [after] = await sql`select current_round, status from public.tournaments where id = ${tid}`;
    check(`Tras la ronda ${n} el torneo avanza o termina`, after!.current_round === n + 1 || after!.status === "finished", after);
    if (after!.status === "running") {
      const [nr] = await sql`select started_at, ends_at from public.rounds where tournament_id = ${tid} and number = ${n + 1}`;
      const [tt] = await sql`select starts_at from public.tournaments where id = ${tid}`;
      const k = (Date.parse(nr!.ends_at) - Date.parse(tt!.starts_at)) / 3_600_000;
      check(`La ronda ${n + 1} cierra a la hora fija (múltiplo de 24 h desde el inicio)`, Math.abs(k - Math.round(k / 24) * 24) < 0.001 && k >= 24, { horasDesdeInicio: k });
    }
    step(`Ronda ${n} (${round!.stage}, Bo${round!.best_of})`, lines);
  }

  // ───────────── 6. Resultados ─────────────
  area = "Resultados";
  const [tf] = await sql`select status from public.tournaments where id = ${tid}`;
  check("El torneo termina", tf!.status === "finished", tf!.status);
  const results = await sql`select r.*, p.username, g.status as reg_status from public.results r join public.registrations g on g.id = r.registration_id left join public.profiles p on p.id = r.user_id where r.tournament_id = ${tid} order by placement`;
  step("Tabla final", results.map((r) => ({ lugar: r.placement, jugador: r.username, estado: r.reg_status, v: r.wins, d: r.losses, e: r.draws, pr: r.pr_delta, medallas: r.new_medals })));
  check("Lugares 1..N sin repetir", results.every((r, i) => r.placement === i + 1));
  const tops = await sql`select r.number, count(m.*)::int mesas, max(r.best_of) bo from public.rounds r join public.matches m on m.round_id = r.id where r.tournament_id = ${tid} and r.stage = 'top' group by r.number order by r.number`;
  step("Top", tops);
  if (N >= 4) check("Top 4: semifinal (2 mesas Bo3) y final (1 mesa Bo3)", tops.map((x) => x.mesas).join(",") === "2,1" && tops.every((x) => x.bo === 3), tops);
  if (N >= 8) check("Comunitario con 8+ cuentas: el campeón gana PR", results[0]!.pr_delta > 0, results[0]!.pr_delta);
  if (expelled) {
    const ex = results.find((r) => r.username === expelled);
    check("El expulsado no gana medallas ni PR", !!ex && (ex.new_medals as string[]).length === 0 && ex.pr_delta === 0, ex && { medallas: ex.new_medals, pr: ex.pr_delta });
    check("El expulsado no queda arriba de quien terminó", !!ex && ex.placement > results.filter((r) => r.reg_status === "checked_in").length, ex?.placement);
    if (ex && ex.pr_delta > 0) note("El expulsado igual gana PR del torneo.", ex.pr_delta);
  }

  // ───────────── 7. Insignia exclusiva y ventana de recompensas ─────────────
  area = "Insignia y recompensas";
  const ev = await sql`select e.*, p.username from public.event_badges e join public.profiles p on p.id = e.user_id where e.tournament_id = ${tid} order by edition`;
  const finishers = results.filter((r) => r.reg_status === "checked_in");
  step("Insignias", ev.map((e) => ({ n: e.edition, de: e.total, jugador: e.username, nivel: e.tier })));
  check("Insignia para cada jugador que terminó", ev.length === finishers.length, { insignias: ev.length, terminaron: finishers.length });
  check("Premium para el top 4, básica para los demás", ev.every((e) => (e.edition <= 4) === (e.tier === "premium")), ev.map((e) => [e.edition, e.tier]));
  check("Los retirados/expulsados no reciben insignia", !ev.some((e) => droppedR1.includes(e.username) || e.username === expelled));
  const champ = results[0]!.user_id as string;
  const rw = await as(champ, (tx) => tx`select public.my_unseen_rewards() as r`);
  check("La ventana de recompensas del campeón trae resultado e insignia", !!rw[0]!.r?.result && (rw[0]!.r?.event_badges?.length ?? rw[0]!.r?.events?.length ?? 0) >= 1, rw[0]!.r);
  check("Aviso de insignia al campeón", (await notes(champ, "Insignia exclusiva premium%")).length === 1);

  // ───────────── 8. Premios ─────────────
  area = "Premios";
  const awards = await sql`select a.*, p.username from public.prize_awards a left join public.profiles p on p.id = a.user_id where a.tournament_id = ${tid} order by a.placement, a.prize_idx`;
  step("Entregas", awards.map((a) => ({ lugar: a.placement, jugador: a.username, premio: a.detail })));
  const per = [1, 2, 3, 4].map((p) => awards.filter((a) => a.placement === p).length);
  if (N >= 4) check("Premios escalonados: 1.º 3 cartas, 2.º 2, 3.º y 4.º 1 (7 en total)", per.join(",") === "3,2,1,1", per);
  for (const a of awards.filter((x) => x.placement === 1)) await as(a.user_id, (tx) => tx`select public.choose_prize(${a.id}, ${"Carta elegida " + a.prize_idx})`);
  check("El staff ve nombre en Pocket e ID de amigo de cada ganador", (await as(org, (tx) => tx`select * from public.staff_prize_awards(${tid})`)).every((x) => x.pocket_name && /^\d{16}$/.test(x.friend_id)));

  // ───────────── 9. Privacidad y volumen de avisos ─────────────
  area = "Privacidad y avisos";
  const allNotes = await sql`select title, body from public.notifications`;
  check("Ningún aviso contiene un ID de amigo", !allNotes.some((x) => [...friendIds].some((f) => `${x.title} ${x.body ?? ""}`.includes(f))));
  const pw = await sql`select password from public.match_secrets`;
  check("Ningún aviso contiene la contraseña de una mesa", !allNotes.some((x) => pw.some((p) => `${x.body ?? ""}`.includes(p.password))));
  const perUser = await sql`select p.username, count(*)::int n from public.notifications n join public.profiles p on p.id = n.user_id group by p.username order by n desc`;
  step("Avisos por persona", perUser.slice(0, 6));
  const orgCount = perUser.find((x) => x.username === "elesh.sim")?.n ?? 0;
  check("Por ventana no llegan avisos de 'Ronda N lista' al staff", (await notes(org, "Ronda % lista%")).length === 0);
    step("Avisos al organizador", { total: orgCount, porTipo: await sql`select title, count(*)::int n from public.notifications where user_id = ${org} group by title order by n desc limit 12` });
  const audit = await sql`select action, count(*)::int n from public.audit_log where tournament_id = ${tid} group by action order by n desc`;
  step("Auditoría", audit);

  const failed = checks.filter((c) => !c.ok);
  step("Fin", { pruebas: checks.length, fallidas: failed.length, hallazgos: hallazgos.length });
  expect(true).toBe(true);
});
