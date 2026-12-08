// Simulación de punta a punta con la configuración de "Interprimates Multiversos":
// comunitario, suizo Bo3 por jornadas + top 8 Bo3, lista cerrada de 15 mazos declarados por ronda,
// 6 premios (dinero, físico, carta libre y carta de una lista). Base local aparte (reta_interprimates),
// cuentas falsas; cada acción la hace quien corresponde con su sesión (rol authenticated + RLS) y el
// motor es el mismo código de la función "core". El reloj se adelanta moviendo las marcas de tiempo.
import postgres from "postgres";
import { execSync } from "node:child_process";
import { readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { nextRound, startTournament, tick } from "../functions/core/logic";

const HOST = process.env.PGHOST ?? "/tmp";
const PORT = process.env.PGPORT ?? "54329";
const DB = "reta_interprimates";
const root = join(__dirname, "..");
const LOG = process.env.SIM_LOG ?? "/tmp/interprimates.json";

let sql: postgres.Sql;
const log: { paso: string; detalle?: unknown }[] = [];
const checks: { ok: boolean; area: string; prueba: string; detalle?: unknown }[] = [];
const tiempos: { accion: string; ms: number }[] = [];
let area = "";
const step = (paso: string, detalle?: unknown) => log.push({ paso, detalle });
const check = (prueba: string, ok: boolean, detalle?: unknown) => checks.push({ ok, area, prueba, detalle });

let seed = 20261130;
const rnd = () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

function psql(args: string) { execSync(`psql -h ${HOST} -p ${PORT} -U postgres -v ON_ERROR_STOP=1 -q ${args}`, { stdio: "pipe" }); }

beforeAll(() => {
  psql(`-d postgres -c "drop database if exists ${DB}" -c "create database ${DB}"`);
  psql(`-d ${DB} -f ${join(root, "tests/00_supabase_stub.sql")}`);
  for (const f of readdirSync(join(root, "migrations")).sort()) psql(`-d ${DB} -f ${join(root, "migrations", f)}`);
  sql = postgres({ host: HOST, port: Number(PORT), user: "postgres", database: DB, onnotice: () => {} });
});
afterAll(async () => {
  writeFileSync(LOG, JSON.stringify({ resumen: { pruebas: checks.length, fallidas: checks.filter((c) => !c.ok).length }, checks, tiempos, log }, null, 2));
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

// Los 15 mazos reales venían en la imagen del anuncio; aquí van nombres de prueba con la misma forma.
const DECKS = ["Charizard Entei", "Suicune Baxcalibur", "M Altaria Greninja", "Magnezone Miraidon", "Hydreigon M Absol", "M Sceptile Greninja", "Hoopa M Sableye", "Hydreigon M Sableye", "Hoopa M Absol", "M Altaria Igglybuff", "Vespiquen Shuckle", "M Lucario", "M Manectric", "M Diancie M Mewtwo", "Dedenne Indeedee"];
const PLAYERS = [
  "kairo_mx", "lunaverde", "dr.voltio", "maremoto22", "tita.cards", "elchavo_tcg", "nebula.mx", "pancho_rayo",
  "brisa_gg", "zurdo.mx", "coral_tcg", "ixchel_07", "rex.bajio", "mictlan99", "sol.pocket", "toto_dragon",
  "neza_ace", "lalo.combo", "frida_tcg", "chilango.ex", "jaguar.gg", "tlaloc_mx", "nahual77", "xolo.pocket",
  "cenote_ex", "huitzi_tcg",
];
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

it("simula Interprimates Multiversos completo", { timeout: 600_000 }, async () => {
  // ───────────── 1. Cuentas y staff ─────────────
  area = "Cuentas y staff";
  const superadmin = await newUser("super.sim", "1988-01-20");
  await sql`insert into public.platform_roles (user_id, role) values (${superadmin}, 'superadmin')`;
  const org = await newUser("org_primates", "1992-07-11");
  const judge = await newUser("arbitro.primates", "1994-10-05");
  await as(superadmin, (tx) => tx`select public.set_platform_role('org_primates', 'organizer', true)`);
  for (const p of PLAYERS) {
    const id = await newUser(p, `${1985 + Math.floor(rnd() * 20)}-0${1 + Math.floor(rnd() * 9)}-1${Math.floor(rnd() * 9)}`);
    skill.set(id, 0.3 + rnd() * 0.7);
  }
  step("Cuentas creadas", { jugadores: PLAYERS.length, organizador: "org_primates", juez: "arbitro.primates" });
  check("Organizador recibe aviso de su rol", (await notes(org, "%organizar torneos%")).length === 1);

  // ───────────── 2. Crear el torneo ─────────────
  area = "Crear torneo";
  const day = (d: number, h: number) => { const x = new Date(Date.now() + d * 86_400_000); x.setUTCHours(h, 0, 0, 0); return x.toISOString(); };
  const config = {
    name: "Interprimates Multiversos", club: "Interprimates", category: "comunitario", format: "swiss_topcut",
    swiss_rounds: 4, top_cut: 8, swiss_best_of: 3, top_best_of: 3,
    pace: { kind: "jornadas", sessions: [{ startsAt: day(2, 1), rounds: [1, 2] }, { startsAt: day(9, 1), rounds: [3, 4] }, { startsAt: day(16, 1), rounds: [5, 6, 7] }] },
    deck_policy: "por_ronda", restrictions: { allowedArchetypes: DECKS }, capacity: 24, checkin_minutes: 30, round_minutes: 50,
    min_rank: 0, starts_at: day(2, 1), auto_advance: true, noshow_minutes: 10, prize_hours: 48,
    prize_list: [
      { place: "1", kind: "dinero", detail: "$100 MXN" },
      { place: "1", kind: "fisico", detail: "Sticker de campeón" },
      { place: "1", kind: "carta", detail: "Carta ★★ que elija el campeón", choice: "libre" },
      { place: "2", kind: "dinero", detail: "$50 MXN" },
      { place: "2", kind: "carta", detail: "Carta ★★ de la colección", choice: "lista", options: ["Opción A ★★", "Opción B ★★", "Opción C ★★", "Opción D ★★"] },
      { place: "3", kind: "dinero", detail: "$50 MXN" },
    ],
    prizes: "Dinero por transferencia y cartas por intercambio dentro de las 48 h siguientes.",
    notes: "Torneo entre clanes. Formato gym trueno con los mazos de la lista.",
  };
  const one = await tryAs(org, (tx) => tx`select public.create_tournament(${sql.json({ ...config, restrictions: { allowedArchetypes: ["Solo Uno"] } })})`);
  check("Rechaza una lista de mazos con un solo mazo", !!one && /al menos 2/.test(one), one);
  const dup = await tryAs(org, (tx) => tx`select public.create_tournament(${sql.json({ ...config, restrictions: { allowedArchetypes: ["M Lucario", "m-lucario"] } })})`);
  check("Rechaza mazos repetidos aunque cambie la escritura", !!dup && /repetidos/.test(dup), dup);
  const badPrize = await tryAs(org, (tx) => tx`select public.create_tournament(${sql.json({ ...config, prize_list: [{ place: "2", kind: "carta", detail: "Carta", choice: "lista", options: ["Sola"] }] })})`);
  check("Rechaza un premio 'de lista' con menos de 2 opciones", !!badPrize && /2 a 12/.test(badPrize), badPrize);
  const contact = await tryAs(org, (tx) => tx`select public.create_tournament(${sql.json({ ...config, notes: "Dudas al whatsapp 55 1234 5678" })})`);
  check("Rechaza notas con datos de contacto", !!contact && /contacto|teléfonos/.test(contact), contact);
  const [{ id: tid }] = await timed("Crear torneo", () => as(org, (tx) => tx`select public.create_tournament(${sql.json(config)}) as id`));
  await as(org, (tx) => tx`select public.publish_tournament(${tid})`);
  await as(org, (tx) => tx`select public.add_staff(${tid}, 'arbitro.primates', 'judge')`);
  const [t0] = await sql`select * from public.tournaments where id = ${tid}`;
  step("Torneo creado y publicado", { codigo: t0!.code, estado: t0!.status, jornadas: config.pace.sessions.map((s) => s.rounds) });
  check("Publicado con inscripción abierta (comunitario no requiere aprobación)", t0!.status === "registration", t0!.status);
  check("Guarda Bo3 en suizo y top cut", t0!.swiss_best_of === 3 && t0!.top_best_of === 3);
  check("Guarda la lista de 15 mazos", (t0!.restrictions.allowedArchetypes as string[]).length === 15);
  check("Guarda los 6 premios y el plazo de 48 h", (t0!.prize_list as unknown[]).length === 6 && t0!.prize_hours === 48);
  check("El juez recibe aviso de que es staff", (await notes(judge, "%juez de un torneo%")).length === 1);

  // ───────────── 3. Inscripción ─────────────
  area = "Inscripción";
  const st = async () => Object.fromEntries((await sql`select user_id, status from public.registrations where tournament_id = ${tid} and user_id is not null`).map((r) => [name(r.user_id), r.status as string]));
  for (const p of PLAYERS) {
    const r = await as(users.get(p)!, (tx) => tx`select public.register(${tid}) as s`);
    step(`${p} se inscribe`, r[0]!.s);
  }
  let s = await st();
  check("24 con lugar y 2 en lista de espera (cupo 24)", Object.values(s).filter((v) => v === "registered").length === 24 && Object.values(s).filter((v) => v === "waitlist").length === 2, s);
  const again = await as(users.get("kairo_mx")!, (tx) => tx`select public.register(${tid}) as s`);
  check("Inscribirse dos veces no duplica", again[0]!.s === "registered");
  check("El staff recibe aviso de cada inscrito y de cada solicitud en espera",
    (await notes(org, "Nuevo inscrito%")).length === 24 && (await notes(org, "Solicitud de lugar%")).length === 2);
  await as(users.get("ixchel_07")!, (tx) => tx`select public.unregister(${tid})`);
  s = await st();
  check("Al darse de baja, sube el primero de la lista de espera", s["cenote_ex"] === "registered" && s["ixchel_07"] === "removed", { cenote_ex: s["cenote_ex"], ixchel_07: s["ixchel_07"] });
  check("Al que sube le llega 'Entraste'", (await notes(users.get("cenote_ex")!, "Entraste a%")).length === 1);

  // Cambio de formato con la inscripción abierta: rondas sí (con aviso), partidas no.
  area = "Editar con inscripción abierta";
  await as(org, (tx) => tx`select public.update_tournament(${tid}, ${sql.json({ swiss_rounds: 5 })})`);
  const fmt = await notes(users.get("lunaverde")!, "Cambió el formato%");
  check("Cambiar rondas avisa a los inscritos", fmt.length === 1, fmt[0]?.body);
  await as(org, (tx) => tx`select public.update_tournament(${tid}, ${sql.json({ swiss_rounds: 4 })})`);
  const bo = await tryAs(org, (tx) => tx`select public.update_tournament(${tid}, ${sql.json({ swiss_best_of: 1 })})`);
  check("No deja cambiar Bo3 a Bo1 con la inscripción abierta", !!bo && /partidas/.test(bo), bo);
  const decks = await tryAs(org, (tx) => tx`select public.update_tournament(${tid}, ${sql.json({ restrictions: { allowedArchetypes: DECKS.slice(0, 5) } })})`);
  check("Sin mazos registrados, la lista de mazos se puede ajustar con la inscripción abierta", decks === null, decks);
  check("Cambiar las reglas de mazo avisa a los inscritos", (await notes(users.get("lunaverde")!, "Cambiaron las reglas de mazo%")).length === 1);
  await as(org, (tx) => tx`select public.update_tournament(${tid}, ${sql.json({ restrictions: { allowedArchetypes: DECKS } })})`);

  // ───────────── 4. Mazos de la ronda 1 ─────────────
  area = "Mazos";
  const deckPath = (uid: string, r: number) => `${tid}/${uid}/r${r}.jpg`;
  const pick = () => DECKS[Math.floor(rnd() * DECKS.length)]!;
  const outside = await tryAs(users.get("kairo_mx")!, (tx) => tx`select public.declare_deck(${tid}, 1, 'Mazo Prohibido', ${deckPath(users.get("kairo_mx")!, 1)})`);
  check("Rechaza un mazo que no está en la lista", !!outside && /lista de mazos permitidos/.test(outside), outside);
  const alias = await tryAs(users.get("kairo_mx")!, (tx) => tx`select public.declare_deck(${tid}, 1, 'm-altaria  GRENINJA', null)`);
  check("Acepta el mazo de la lista escrito distinto (mayúsculas, guiones)", alias === null, alias);
  const [kd] = await sql`select d.archetype, d.screenshot, d.status from public.deck_declarations d join public.registrations r on r.id = d.registration_id where d.tournament_id = ${tid} and r.user_id = ${users.get("kairo_mx")!}`;
  check("Con lista se elige con un botón: sin captura, aprobado y con el nombre de la lista", kd?.screenshot === null && kd?.status === "approved" && kd?.archetype === "M Altaria Greninja", kd);
  const lazy = ["rex.bajio", "mictlan99", "toto_dragon"]; // no declaran a tiempo
  for (const p of PLAYERS) {
    if (p === "kairo_mx" || lazy.includes(p) || s[p] === "removed") continue;
    await as(users.get(p)!, (tx) => tx`select public.declare_deck(${tid}, 1, ${pick()}, null)`);
  }
  const deckNotes = (await notes(org, "%por revisar%")).length;
  check("Con lista no llegan avisos de mazos por revisar al staff", deckNotes === 0, deckNotes);
  const pendingReview = (await sql`select count(*)::int n from public.deck_declarations where tournament_id = ${tid} and status = 'unreviewed'`)[0]!.n;
  check("Ningún mazo queda pendiente de revisión", pendingReview === 0, pendingReview);
  const locked = await tryAs(org, (tx) => tx`select public.update_tournament(${tid}, ${sql.json({ restrictions: { allowedArchetypes: DECKS.slice(0, 5) } })})`);
  check("Con mazos ya registrados la lista ya no se puede cambiar", !!locked && /mazos registrados/.test(locked), locked);
  // Recordatorio de mazo 24 h antes a quien no declaró.
  const reminders = await sql`select public._deck_reminders(${new Date(Date.parse(config.starts_at) - 20 * 3_600_000)}) as n`;
  check("Recordatorio de mazo solo a los que no declararon (3)", reminders[0]!.n === 3, reminders[0]!.n);
  const decl = await sql`select d.id, r.user_id from public.deck_declarations d join public.registrations r on r.id = d.registration_id where d.tournament_id = ${tid} and d.round = 1`;
  for (const d of decl) await as(judge, (tx) => tx`select public.review_deck(${d.id}, ${name(d.user_id) !== "zurdo.mx"}, ${name(d.user_id) === "zurdo.mx" ? "La captura no coincide con el mazo declarado." : null})`);
  check("Marcar infracción avisa al jugador", (await notes(users.get("zurdo.mx")!, "Tu mazo no cumple%")).length === 1);
  const peekDeck = await as(users.get("lunaverde")!, (tx) => tx`select count(*)::int n from public.deck_declarations where tournament_id = ${tid}`);
  check("Un jugador solo ve su propio mazo (RLS)", peekDeck[0]!.n === 1, peekDeck[0]!.n);

  // ───────────── 5. Check-in y arranque ─────────────
  area = "Check-in y arranque";
  await sql`update public.tournaments set starts_at = now() + interval '10 minutes' where id = ${tid}`;
  const absent = ["rex.bajio", "mictlan99"];
  s = await st();
  for (const [p, status] of Object.entries(s)) {
    if (status === "removed" || absent.includes(p)) continue;
    await as(users.get(p)!, (tx) => tx`select public.checkin(${tid})`);
  }
  /** Llega el día de la jornada k: su hora pasa a "ahora" (y la de la ronda ya emparejada, si existe). */
  async function arriveSession(k: number) {
    await sql`update public.tournaments set pace = jsonb_set(pace, ${sql.array(["sessions", String(k), "startsAt"])}, to_jsonb((now() - interval '1 minute')::text)) where id = ${tid}`;
  }
  await arriveSession(0);
  await timed("Empezar torneo (cerrar check-in + ronda 1)", () => startTournament(sql, tid, org));
  s = await st();
  const playing = Object.entries(s).filter(([, v]) => v === "checked_in").map(([k]) => k);
  step("Torneo empezado", { juegan: playing.length, faltas: absent, estados: s });
  check("Los 2 sin check-in quedan como 'No se presentó'", absent.every((p) => s[p] === "no_show"));
  check("El de lista de espera con check-in entra al liberarse lugares", s["huitzi_tcg"] === "checked_in", s["huitzi_tcg"]);
  check("Juegan 23 (26 inscritos − 1 baja − 2 faltas): habrá bye", playing.length === 23, playing.length);
  const [r1] = await sql`select * from public.rounds where tournament_id = ${tid} and number = 1`;
  check("Ronda 1 es suizo Bo3", r1!.stage === "swiss" && r1!.best_of === 3);
  const r1Note = await sql`select body from public.notifications where title like 'Ronda 1: Mesa%'`;
  check("Aviso de mesa dice 'al mejor de 3'", r1Note.length >= 22 && r1Note.every((x) => /mejor de 3/i.test(x.body)), r1Note[0]?.body);
  const bye = await sql`select count(*)::int n from public.notifications where title = 'Ronda 1: bye'`;
  check("Con 23 jugadores, uno recibe aviso de bye", bye[0]!.n === 1, bye[0]!.n);

  // ───────────── 6. Rondas ─────────────
  const regRows = await sql`select id, user_id from public.registrations where tournament_id = ${tid}`;
  const regUser = new Map(regRows.map((r) => [r.id as string, r.user_id as string]));
  const who = (reg: string | null) => (reg ? name(regUser.get(reg)!) : "BYE");
  const opponents = new Map<string, Set<string>>();
  const drama = new Set<string>();
  const roundSummaries: unknown[] = [];
  let dropper = "";

  /** Juega una mesa normal: los dos llegan, uno reporta, el otro confirma. */
  async function play(m: postgres.Row, bestOf: number, stage: string) {
    const ua = regUser.get(m.a)!, ub = regUser.get(m.b)!;
    await as(ua, (tx) => tx`select public.table_checkin(${m.id})`);
    await as(ub, (tx) => tx`select public.table_checkin(${m.id})`);
    const win = Math.ceil(bestOf / 2);
    let ga = 0, gb = 0;
    while (ga < win && gb < win) { if (rnd() < skill.get(ua)! / (skill.get(ua)! + skill.get(ub)!)) ga++; else gb++; }
    void stage;
    await as(ua, (tx) => tx`select public.report_result(${m.id}, ${ga}, ${gb}, 0)`);
    await as(ub, (tx) => tx`select public.confirm_result(${m.id})`);
    return [ga, gb] as const;
  }

  for (let guard = 0; guard < 12; guard++) {
    const [t] = await sql`select * from public.tournaments where id = ${tid}`;
    if (t!.status === "finished") break;
    const [round] = await sql`select * from public.rounds where tournament_id = ${tid} and number = ${t!.current_round}`;
    const n = round!.number as number;
    area = `Ronda ${n}${round!.stage === "top" ? " (top cut)" : ""}`;
    const ms = await sql`select * from public.matches where round_id = ${round!.id} order by table_no`;
    const lines: string[] = [];

    // Mazos de la siguiente ronda (por ronda): la ronda actual ya no se puede.
    const late = await tryAs(regUser.get(ms[0]!.a)!, (tx) => tx`select public.declare_deck(${tid}, ${n}, ${DECKS[1]!}, ${deckPath(regUser.get(ms[0]!.a)!, n)})`);
    if (n === 1) check("No deja declarar para la ronda ya emparejada", !!late && /ya está emparejada/.test(late), late);
    for (const m of ms) for (const reg of [m.a, m.b]) {
      if (!reg) continue;
      await as(regUser.get(reg)!, (tx) => tx`select public.declare_deck(${tid}, ${n + 1}, ${pick()}, null)`).catch(() => {});
    }

    for (const m of ms) {
      if (!m.b) { check(`El bye se confirma solo`, m.status === "confirmed"); lines.push(`Mesa ${m.table_no}: ${who(m.a)} (bye)`); continue; }
      if (round!.stage === "swiss") {
        const rematch = opponents.get(m.a)?.has(m.b) ?? false;
        if (rematch) check("Sin revancha en suizo", false, `${who(m.a)} vs ${who(m.b)}`);
        opponents.set(m.a, (opponents.get(m.a) ?? new Set()).add(m.b));
        opponents.set(m.b, (opponents.get(m.b) ?? new Set()).add(m.a));
      }
      const ua = regUser.get(m.a)!, ub = regUser.get(m.b)!;
      const win = Math.ceil(round!.best_of / 2);

      // R1: el rival no llega → avisos a los 3 y 7 min, llamar juez (sin duplicar caso), victoria por ausencia.
      if (n === 1 && !drama.has("ausencia")) {
        drama.add("ausencia");
        await as(ua, (tx) => tx`select public.table_checkin(${m.id})`);
        const early = await tryAs(ua, (tx) => tx`select public.claim_no_show(${m.id})`);
        check("No deja reclamar la victoria antes de 10 min", !!early && /Todavía no/.test(early), early);
        await sql`select public._absent_nudges(${new Date(Date.parse(round!.started_at) + 3.5 * 60_000)})`;
        await sql`select public._absent_nudges(${new Date(Date.parse(round!.started_at) + 7.5 * 60_000)})`;
        const nudges = await notes(ub, "Tu rival te espera%");
        check("El ausente recibe 2 avisos (3 y 7 min); el segundo menciona la victoria por ausencia", nudges.length === 2 && /10 minutos/.test(nudges[1]!.body), nudges.map((x) => x.body));
        const c1 = await as(ua, (tx) => tx`select public.call_judge(${m.id}, 'ausente') as c`);
        const c2 = await as(ua, (tx) => tx`select public.call_judge(${m.id}, 'ausente') as c`);
        check("Llamar al juez dos veces no abre dos casos", c1[0]!.c === c2[0]!.c);
        check("Al ausente le llega 'Llamaron al juez'", (await notes(ub, "Llamaron al juez%")).length === 1);
        await sql`update public.rounds set started_at = started_at - interval '11 minutes' where id = ${round!.id}`;
        await as(ua, (tx) => tx`select public.claim_no_show(${m.id})`);
        const [mm] = await sql`select status, confirmed_how, winner from public.matches where id = ${m.id}`;
        const [rb] = await sql`select status from public.registrations where id = ${m.b}`;
        const [cs] = await sql`select status from public.cases where id = ${c1[0]!.c}`;
        check("Victoria por ausencia: mesa confirmada para quien llegó", mm!.status === "confirmed" && mm!.confirmed_how === "ausencia" && mm!.winner === m.a, mm);
        check("El ausente sale del torneo", rb!.status === "dropped", rb!.status);
        check("El caso de ausencia se cierra solo", cs!.status === "resolved", cs!.status);
        check("El staff recibe 'Victoria por ausencia'", (await notes(org, "Victoria por ausencia%")).length === 1);
        lines.push(`Mesa ${m.table_no}: ${who(m.a)} gana por ausencia de ${who(m.b)}`);
        continue;
      }
      // R1: disputa del marcador → decide el juez.
      if (n === 1 && !drama.has("disputa")) {
        drama.add("disputa");
        await as(ua, (tx) => tx`select public.table_checkin(${m.id})`);
        await as(ub, (tx) => tx`select public.table_checkin(${m.id})`);
        await as(ua, (tx) => tx`select public.report_result(${m.id}, 2, 0, 0)`);
        const c = await as(ub, (tx) => tx`select public.dispute_result(${m.id}) as c`);
        check("Disputar avisa al staff con el caso", (await notes(org, `Caso #${c[0]!.c}%`)).length >= 1);
        const blocked = await tryAs(ua, (tx) => tx`select public.report_result(${m.id}, 2, 1, 0)`);
        check("Con disputa abierta no se puede volver a reportar", !!blocked && /disputa/.test(blocked), blocked);
        const early = await tryAs(judge, (tx) => tx`select public.resolve_case(${c[0]!.c}, 'Listo')`);
        check("No deja cerrar el caso sin poner el resultado", !!early, early);
        await as(judge, (tx) => tx`select public.judge_message(${c[0]!.c}, 'Mándenme captura del historial de la partida.')`);
        await as(ub, (tx) => tx`select public.case_reply(${c[0]!.c}, 'envio_captura', ${`${tid}/${ub}/caso.jpg`})`);
        await as(judge, (tx) => tx`select public.staff_set_result(${m.id}, 1, 2, 0, false, 'Revisé el historial: fue 1-2')`);
        const [cs] = await sql`select status from public.cases where id = ${c[0]!.c}`;
        check("Poner el resultado cierra el caso de disputa", cs!.status === "resolved");
        lines.push(`Mesa ${m.table_no}: disputa; el juez fija ${who(m.a)} 1-2 ${who(m.b)}`);
        continue;
      }
      // R2: pausa (no se puede reclamar ausencia en pausa) y desconexión que se repite.
      if (n === 2 && !drama.has("pausa")) {
        drama.add("pausa");
        await as(judge, (tx) => tx`select public.staff_round_clock(${round!.id}, 'pausar', 5)`);
        await as(ua, (tx) => tx`select public.table_checkin(${m.id})`);
        const paused = await tryAs(ua, (tx) => tx`select public.claim_no_show(${m.id})`);
        check("En pausa no se puede reclamar la victoria por ausencia", !!paused && /pausa/.test(paused), paused);
        await as(judge, (tx) => tx`select public.staff_round_clock(${round!.id}, 'reanudar', 5)`);
        await as(judge, (tx) => tx`select public.staff_round_clock(${round!.id}, 'agregar', 5)`);
        await as(ub, (tx) => tx`select public.table_checkin(${m.id})`);
        const g0 = (await sql`select generation from public.match_secrets where match_id = ${m.id}`)[0]!.generation;
        const d = await as(ub, (tx) => tx`select public.report_disconnect(${m.id}, 'yo', true) as r`);
        const g1 = (await sql`select generation from public.match_secrets where match_id = ${m.id}`)[0]!.generation;
        check("Primera desconexión: se repite con contraseña nueva", d[0]!.r === "repetir" && g1 === g0 + 1, { r: d[0]!.r, g0, g1 });
        await as(ua, (tx) => tx`select public.quick_message(${m.id}, 'buscando')`);
        const spam = await tryAs(ua, (tx) => tx`select public.quick_message(${m.id}, 'dame_2')`);
        check("Mensajes rápidos limitados (uno cada 10 s)", !!spam && /segundos/.test(spam), spam);
        const free = await tryAs(ua, (tx) => tx`select public.quick_message(${m.id}, 'mi whatsapp')`);
        check("No hay chat libre: solo mensajes predefinidos", !!free && /no válido/.test(free), free);
        const outsider = users.get("frida_tcg")!;
        if (outsider !== ua && outsider !== ub) {
          const peek = await tryAs(outsider, (tx) => tx`select public.table_private(${m.id})`);
          check("Un jugador ajeno no ve contraseña ni ID de amigo de otra mesa", !!peek, peek);
        }
        const [ga, gb] = [2, 1];
        await as(ua, (tx) => tx`select public.report_result(${m.id}, ${ga}, ${gb}, 0)`);
        await as(ub, (tx) => tx`select public.confirm_result(${m.id})`);
        lines.push(`Mesa ${m.table_no}: pausa, desconexión y se repite; ${who(m.a)} 2-1 ${who(m.b)}`);
        continue;
      }
      // R3: el rival no confirma → se confirma solo; otra mesa empata por tiempo (1-1).
      if (n === 3 && !drama.has("auto")) {
        drama.add("auto");
        await as(ua, (tx) => tx`select public.table_checkin(${m.id})`);
        await as(ub, (tx) => tx`select public.table_checkin(${m.id})`);
        await as(ua, (tx) => tx`select public.report_result(${m.id}, 2, 0, 0)`);
        await sql`update public.matches set reported_at = now() - interval '6 minutes' where id = ${m.id}`;
        await sql`select public._auto_confirm()`;
        const [mm] = await sql`select status, confirmed_how from public.matches where id = ${m.id}`;
        check("Sin respuesta del rival, el reporte se confirma solo a los 5 min", mm!.status === "confirmed" && mm!.confirmed_how === "auto", mm);
        lines.push(`Mesa ${m.table_no}: ${who(m.a)} 2-0 ${who(m.b)} (confirmación automática)`);
        continue;
      }
      if (n === 3 && !drama.has("empate")) {
        drama.add("empate");
        await as(ua, (tx) => tx`select public.table_checkin(${m.id})`);
        await as(ub, (tx) => tx`select public.table_checkin(${m.id})`);
        await as(ua, (tx) => tx`select public.report_result(${m.id}, 1, 1, 0)`);
        await as(ub, (tx) => tx`select public.confirm_result(${m.id})`);
        const [mm] = await sql`select winner from public.matches where id = ${m.id}`;
        check("En suizo se acepta empate por tiempo 1-1 (sin ganador)", mm!.winner === null);
        lines.push(`Mesa ${m.table_no}: ${who(m.a)} 1-1 ${who(m.b)} (empate por tiempo)`);
        continue;
      }
      // Top cut: no hay empates.
      if (round!.stage === "top" && !drama.has("top-empate")) {
        drama.add("top-empate");
        await as(ua, (tx) => tx`select public.table_checkin(${m.id})`);
        await as(ub, (tx) => tx`select public.table_checkin(${m.id})`);
        const tie = await tryAs(ua, (tx) => tx`select public.report_result(${m.id}, 1, 1, 0)`);
        check("En top cut no se acepta empate", !!tie && /no es válido/.test(tie), tie);
        const short = await tryAs(ua, (tx) => tx`select public.report_result(${m.id}, 1, 0, 0)`);
        check("En top cut Bo3 hay que ganar 2 partidas", !!short && /no es válido/.test(short), short);
      }
      const [ga, gb] = await play(m, round!.best_of, round!.stage);
      void win;
      lines.push(`Mesa ${m.table_no}: ${who(m.a)} ${ga}-${gb} ${who(m.b)}`);
    }

    const open = await sql`select count(*)::int n from public.matches where round_id = ${round!.id} and status <> 'confirmed'`;
    check(`Todas las mesas confirmadas`, open[0]!.n === 0, open[0]!.n);
    const [rr] = await sql`select ready_notified_at, auto_hold from public.rounds where id = ${round!.id}`;
    check("Se marca la ronda como lista", !!rr!.ready_notified_at);
    const ready = await notes(org, `Ronda ${n} lista%`);
    const lastOne = round!.stage === "top" && ms.length === 1;
    const sameSession = config.pace.sessions.some((x) => x.rounds.includes(n) && x.rounds.includes(n + 1));
    if (!lastOne) check(`Aviso 'Ronda ${n} lista' al staff, ${sameSession ? "con salida automática" : "pidiendo avanzar desde el Panel (cambia de jornada)"}`,
      ready.length === 1 && (sameSession ? /sale sola/.test(ready[0]!.body) : /desde el Panel/.test(ready[0]!.body)), ready[0]?.body);
    roundSummaries.push({ ronda: n, etapa: round!.stage, mesas: lines });
    step(`Ronda ${n} (${round!.stage}, Bo${round!.best_of})`, lines);

    // Avance: misma jornada → sale solo a los 60 s; otra jornada → el staff decide.
    const before = (await sql`select current_round, status from public.tournaments where id = ${tid}`)[0]!;
    if (sameSession) {
      if (n === 5 && !drama.has("freno")) {
        drama.add("freno");
        await as(judge, (tx) => tx`select public.set_round_hold(${tid}, true)`);
        await tick(sql, Date.now() + 61_000);
        const held = (await sql`select current_round from public.tournaments where id = ${tid}`)[0]!;
        check("Con 'Detener avance automático' no sale sola", held.current_round === n, held.current_round);
        await as(judge, (tx) => tx`select public.set_round_hold(${tid}, false)`);
      }
      await tick(sql, Date.now() + 30_000);
      const notYet = (await sql`select current_round from public.tournaments where id = ${tid}`)[0]!;
      check("No sale antes del minuto de gracia", notYet.current_round === n, notYet.current_round);
      const rep = await timed(`Avance automático R${n}→R${n + 1}`, () => tick(sql, Date.now() + 61_000));
      const after = (await sql`select current_round, status from public.tournaments where id = ${tid}`)[0]!;
      check(`Sale sola la siguiente ronda tras 1 minuto`, after.current_round === n + 1 || after.status === "finished", { antes: before, despues: after, rep });
    } else {
      const isFinal = round!.stage === "top" && ms.length === 1;
      if (isFinal) {
        check("Aviso de la final: el torneo se cierra solo", ready.length === 1 && /se cierra solo/.test(ready[0]!.body), ready[0]?.body);
        await tick(sql, Date.now() + 30_000);
        check("No se cierra antes del minuto de gracia", (await sql`select status from public.tournaments where id = ${tid}`)[0]!.status === "running");
        const rep = await timed("Cierre automático tras la final", () => tick(sql, Date.now() + 61_000));
        const fin = (await sql`select status from public.tournaments where id = ${tid}`)[0]!;
        check("Tras la final el torneo se cierra solo, también por jornadas", fin.status === "finished", { fin, rep });
        continue;
      }
      await tick(sql, Date.now() + 120_000);
      const still = (await sql`select current_round from public.tournaments where id = ${tid}`)[0]!;
      check("Entre jornadas no avanza solo", still.current_round === n, still.current_round);
      if (n === 2) {
        const [d] = await sql`select user_id from public.registrations where tournament_id = ${tid} and status = 'checked_in' and user_id is not null order by created_at desc limit 1`;
        dropper = name(d!.user_id);
        await as(d!.user_id, (tx) => tx`select public.drop_tournament(${tid})`);
        const again = await tryAs(d!.user_id, (tx) => tx`select public.drop_tournament(${tid})`);
        check("Retirarse dos veces no hace nada raro", !!again && /No estás jugando/.test(again), again);
        step(`${dropper} se retira entre jornadas`);
      }
      await timed(`Staff empareja R${n}→${isFinal ? "fin" : `R${n + 1}`}`, () => nextRound(sql, tid, org));
      if (!isFinal) {
        const k = config.pace.sessions.findIndex((x) => x.rounds.includes(n + 1));
        const [nr] = await sql`select started_at from public.rounds where tournament_id = ${tid} and number = ${n + 1}`;
        check(`Emparejada antes: la ronda ${n + 1} queda a la hora de la jornada ${k + 1}`, Math.abs(Date.parse(nr!.started_at) - Date.parse(config.pace.sessions[k]!.startsAt)) < 1000, { ronda: nr!.started_at, jornada: config.pace.sessions[k]!.startsAt });
        check(`Los jugadores ya tienen aviso de su mesa de la ronda ${n + 1}`, (await sql`select count(*)::int n from public.notifications where title like ${`Ronda ${n + 1}:%`}`)[0]!.n > 0);
        await arriveSession(k);
        await sql`update public.rounds set started_at = now(), ends_at = now() + interval '50 minutes' where tournament_id = ${tid} and number = ${n + 1}`;
      }
      const dup = await nextRound(sql, tid, org).then(() => null).catch((e: Error) => e.message);
      check("Pulsar 'Emparejar' dos veces no crea otra ronda", !!dup, dup);
    }
  }

  // ───────────── 7. Top cut y final ─────────────
  area = "Top cut";
  const tops = await sql`select r.number, count(m.*)::int mesas, max(r.best_of) bo from public.rounds r join public.matches m on m.round_id = r.id where r.tournament_id = ${tid} and r.stage = 'top' group by r.number order by r.number`;
  check("Top 8 → 4 → 2: tres rondas de eliminación", tops.map((x) => x.mesas).join(",") === "4,2,1", tops);
  check("Todas las rondas de eliminación son Bo3", tops.every((x) => x.bo === 3));
  const topNote = await sql`select body from public.notifications where title like 'Ronda 5:%' limit 1`;
  check("El aviso del top cut explica 'gana quien gane 2 partidas'", /gane 2/.test(topNote[0]?.body ?? ""), topNote[0]?.body);

  // ───────────── 8. Resultados, PR y medallas ─────────────
  area = "Resultados";
  const [tf] = await sql`select status from public.tournaments where id = ${tid}`;
  check("El torneo termina", tf!.status === "finished", tf!.status);
  const results = await sql`select r.*, p.username from public.results r left join public.profiles p on p.id = r.user_id where r.tournament_id = ${tid} order by placement`;
  const table = results.map((r) => ({ lugar: r.placement, jugador: r.username, v: r.wins, d: r.losses, e: r.draws, pr: r.pr_delta, medallas: r.new_medals }));
  step("Tabla final", table);
  check("Lugares 1..N sin repetir", results.every((r, i) => r.placement === i + 1));
  const [final] = await sql`select m.winner from public.matches m join public.rounds r on r.id = m.round_id where m.tournament_id = ${tid} order by r.number desc limit 1`;
  check("El campeón es quien ganó la final", final!.winner === results[0]!.registration_id);
  check("Comunitario con 8+ cuentas: el campeón gana PR", results[0]!.pr_delta > 0, results[0]!.pr_delta);
  const champMedal = await sql`select tier, edition from public.medals where tournament_id = ${tid} and user_id = ${results[0]!.user_id}`;
  check("El campeón gana la medalla de campeón, Nº 001", champMedal[0]?.tier === "campeon" && champMedal[0]?.edition === 1, champMedal);
  check("Todos los que jugaron reciben aviso de resultado", (await sql`select count(distinct user_id)::int n from public.notifications where link = ${"/resultado/" + tid}`)[0]!.n === results.length);
  const dropped = results.find((r) => r.username === dropper);
  check("Quien se retiró recibe derrota por las rondas suizas que no jugó", !!dropped && dropped.pr_breakdown.rondasSinJugar === 2, dropped?.pr_breakdown);

  // ───────────── 9. Premios ─────────────
  area = "Premios";
  const awards = await sql`select a.*, p.username from public.prize_awards a left join public.profiles p on p.id = a.user_id where a.tournament_id = ${tid} order by a.placement, a.prize_idx`;
  step("Entregas creadas", awards.map((a) => ({ id: a.id, lugar: a.placement, jugador: a.username, premio: a.detail, elige: a.choice_mode })));
  check("6 entregas: 3 del 1.º, 2 del 2.º, 1 del 3.º", awards.length === 6 && awards.filter((a) => a.placement === 1).length === 3 && awards.filter((a) => a.placement === 2).length === 2, awards.map((a) => [a.placement, a.detail]));
  const champ = awards.find((a) => a.placement === 1)!.user_id as string;
  const second = awards.find((a) => a.placement === 2)!.user_id as string;
  check("El campeón recibe 'Ganaste premio' con plazo para elegir", (await notes(champ, "Ganaste premio%")).length === 1);
  check("El staff recibe 'Premios por entregar'", (await notes(org, "Premios por entregar%")).length === 1);
  const spy = await as(users.get("lunaverde")!, (tx) => tx`select count(*)::int n from public.prize_awards where tournament_id = ${tid}`);
  check("Otro jugador no ve los premios de los demás (RLS)", users.get("lunaverde") === champ || users.get("lunaverde") === second || spy[0]!.n === 0, spy[0]!.n);
  const notStaff = await tryAs(users.get("frida_tcg")!, (tx) => tx`select * from public.staff_prize_awards(${tid})`);
  check("Un jugador no puede ver la lista de entregas (con IDs de amigo)", !!notStaff, notStaff);
  const staffView = await as(org, (tx) => tx`select * from public.staff_prize_awards(${tid})`);
  check("El staff ve nombre en Pocket e ID de amigo de cada ganador", staffView.every((x) => x.pocket_name && /^\d{16}$/.test(x.friend_id)));

  const libre = awards.find((a) => a.choice_mode === "libre")!;
  const lista = awards.find((a) => a.choice_mode === "lista")!;
  const early = await tryAs(org, (tx) => tx`select public.choose_prize(${lista.id}, 'Opción A ★★')`);
  check("El organizador no puede elegir por el ganador antes de 24 h", !!early && /24 horas/.test(early), early);
  const contactChoice = await tryAs(champ, (tx) => tx`select public.choose_prize(${libre.id}, 'escríbeme al 55 1234 5678')`);
  check("La elección libre bloquea datos de contacto", !!contactChoice, contactChoice);
  await as(champ, (tx) => tx`select public.choose_prize(${libre.id}, 'Carta Legendaria ★★')`);
  const wrong = await tryAs(second, (tx) => tx`select public.choose_prize(${lista.id}, 'Opción Z')`);
  check("Elegir fuera de la lista se rechaza", !!wrong && /opciones/.test(wrong), wrong);
  await as(second, (tx) => tx`select public.choose_prize(${lista.id}, 'Opción C ★★')`);
  const twice = await tryAs(second, (tx) => tx`select public.choose_prize(${lista.id}, 'Opción A ★★')`);
  check("Ya elegido no se puede cambiar", !!twice && /Ya se eligió/.test(twice), twice);
  check("El staff recibe 'Premio elegido'", (await notes(org, "Premio elegido%")).length === 2);

  // Entregas: dinero (contactado → entregado), carta (solicitud → entregado), uno vence y otro no llega.
  const money1 = awards.find((a) => a.placement === 1 && a.kind === "dinero")!;
  await as(org, (tx) => tx`select public.prize_step(${money1.id}, 'contactado')`);
  const safe = await notes(champ, "El organizador te contactará%");
  check("Dinero: aviso de contacto con advertencia contra fraudes", safe.length === 1 && /NIP/.test(safe[0]!.body), safe[0]?.body);
  await as(org, (tx) => tx`select public.prize_step(${money1.id}, 'entregado')`);
  await as(champ, (tx) => tx`select public.confirm_prize(${money1.id}, true)`);
  const notYours = await tryAs(second, (tx) => tx`select public.confirm_prize(${money1.id}, true)`);
  check("Nadie más puede confirmar un premio ajeno", !!notYours, notYours);
  await as(org, (tx) => tx`select public.prize_step(${libre.id}, 'enviado')`);
  check("Carta: aviso de aceptar solicitud en Pocket", (await notes(champ, "Acepta la solicitud%")).length === 1);
  await as(org, (tx) => tx`select public.prize_step(${libre.id}, 'entregado')`);
  await as(champ, (tx) => tx`select public.confirm_prize(${libre.id}, true)`);
  const tooSoon = await tryAs(second, (tx) => tx`select public.confirm_prize(${lista.id}, false)`);
  check("'No me llegó' no se puede antes de que venza el plazo", !!tooSoon && /plazo/.test(tooSoon), tooSoon);
  const overdue = await sql`select public._prize_overdue(${new Date(Date.now() + 49 * 3_600_000)}) as n`;
  check("Al vencer 48 h se marcan las 4 entregas pendientes", overdue[0]!.n === 4, overdue[0]!.n);
  check("Vencido: aviso al staff y al ganador", (await notes(org, "Venció el plazo%")).length === 4 && (await notes(second, "Venció el plazo%")).length === 2);
  await as(second, (tx) => tx`select public.confirm_prize(${lista.id}, false)`);
  const [pc] = await sql`select c.kind, c.status from public.prize_awards a join public.cases c on c.id = a.case_id where a.id = ${lista.id}`;
  check("'No me llegó' abre un caso de premio con el juez", pc?.kind === "premio" && pc.status === "open", pc);
  const done = await sql`select count(*)::int n from public.prize_awards where tournament_id = ${tid} and received_at is not null`;
  check("2 premios confirmados como recibidos", done[0]!.n === 2, done[0]!.n);

  // ───────────── 10. Privacidad, avisos y bitácora ─────────────
  area = "Privacidad y avisos";
  const allNotes = await sql`select title, body from public.notifications`;
  const leaks = allNotes.filter((x) => [...friendIds].some((f) => `${x.title} ${x.body ?? ""}`.includes(f)));
  check("Ningún aviso contiene un ID de amigo", leaks.length === 0, leaks.slice(0, 3));
  const pw = await sql`select password from public.match_secrets`;
  const pwLeaks = allNotes.filter((x) => pw.some((p) => `${x.body ?? ""}`.includes(p.password)));
  check("Ningún aviso contiene la contraseña de una mesa", pwLeaks.length === 0, pwLeaks.slice(0, 3));
  const byKind = await sql`select kind, count(*)::int n from public.notifications group by kind order by n desc`;
  step("Avisos enviados por tipo", byKind);
  const perPlayer = await sql`select p.username, count(*)::int n from public.notifications n join public.profiles p on p.id = n.user_id group by p.username order by n desc limit 5`;
  step("Jugadores con más avisos", perPlayer);
  const audit = await sql`select action, count(*)::int n from public.audit_log where tournament_id = ${tid} group by action order by n desc`;
  step("Auditoría del torneo", audit);
  check("La auditoría registra rondas, juez, pausas, premios y retiros", ["Empezó el torneo", "Terminó el torneo", "Se retiró"].every((a) => audit.some((x) => x.action === a)) && audit.some((x) => /Reloj de ronda/.test(x.action)) && audit.some((x) => /Premio/.test(x.action)), audit.map((x) => x.action));
  step("Resumen de rondas", roundSummaries);

  const failed = checks.filter((c) => !c.ok);
  step("Fin", { pruebas: checks.length, fallidas: failed.length });
  expect(failed, JSON.stringify(failed, null, 2)).toEqual([]);
});
