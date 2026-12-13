// Prueba de punta a punta contra un Postgres local con las migraciones aplicadas.
// Crea una base limpia, juega torneos completos y revisa reglas, permisos y resultados.
import postgres from "postgres";
import { execSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { nextRound, startTournament, tick } from "../functions/core/logic";

const HOST = process.env.PGHOST ?? "/tmp";
const PORT = process.env.PGPORT ?? "54329";
const DB = "reta_test";
const root = join(__dirname, "..");

let sql: postgres.Sql;

function psql(args: string) {
  execSync(`psql -h ${HOST} -p ${PORT} -U postgres -v ON_ERROR_STOP=1 -q ${args}`, { stdio: "pipe" });
}

beforeAll(() => {
  psql(`-d postgres -c "drop database if exists ${DB}" -c "create database ${DB}"`);
  psql(`-d ${DB} -f ${join(root, "tests/00_supabase_stub.sql")}`);
  for (const f of readdirSync(join(root, "migrations")).sort()) psql(`-d ${DB} -f ${join(root, "migrations", f)}`);
  sql = postgres({ host: HOST, port: Number(PORT), user: "postgres", database: DB, onnotice: () => {} });
});
afterAll(async () => { await sql?.end(); });

/** Ejecuta como un usuario con sesión (rol authenticated y RLS activo). */
async function as<T>(uid: string, fn: (tx: postgres.TransactionSql) => Promise<T>): Promise<T> {
  return sql.begin(async (tx) => {
    await tx`select set_config('request.jwt.claim.sub', ${uid}, true), set_config('request.jwt.claim.role', 'authenticated', true)`;
    await tx`set local role authenticated`;
    return fn(tx);
  }) as Promise<T>;
}

async function newUser(name: string, birth = "1995-05-14"): Promise<string> {
  const [u] = await sql`insert into auth.users (email) values (${name + "@prueba.mx"}) returning id`;
  await as(u!.id, (tx) => tx`select public.complete_onboarding(${name}, ${birth}::date, ${name.slice(0, 12)}, '4821093755126604', 'America/Mexico_City')`);
  return u!.id;
}

async function playRound(tournamentId: string, pick: (a: string, b: string) => "a" | "b") {
  const [t] = await sql`select * from public.tournaments where id = ${tournamentId}`;
  const ms = await sql`
    select m.*, ra.user_id as ua, rb.user_id as ub, r.best_of from public.matches m
    join public.rounds r on r.id = m.round_id and r.number = ${t!.current_round}
    join public.registrations ra on ra.id = m.a left join public.registrations rb on rb.id = m.b
    where m.tournament_id = ${tournamentId} and m.status <> 'confirmed'`;
  for (const m of ms) {
    const win = Math.ceil(m.best_of / 2);
    const aWins = pick(m.ua, m.ub) === "a";
    await as(m.ua, (tx) => tx`select public.report_result(${m.id}, ${aWins ? win : 0}, ${aWins ? 0 : win}, 0)`);
    await as(m.ub, (tx) => tx`select public.confirm_result(${m.id})`);
  }
}

describe("cuentas", () => {
  it("rechaza a menores de 18 y no guarda nada", async () => {
    const [u] = await sql`insert into auth.users (email) values ('menor@prueba.mx') returning id`;
    await expect(as(u!.id, (tx) => tx`select public.complete_onboarding('menor', '2010-01-01', 'Menor', '1234567890123456')`))
      .rejects.toThrow(/mayores de 18/);
    await as(u!.id, (tx) => tx`select public.delete_minor_account()`);
    const left = await sql`select 1 from auth.users where id = ${u!.id}`;
    expect(left.length).toBe(0);
  });

  it("filtra usuarios ofensivos y repetidos", async () => {
    await newUser("kairo_mx");
    const [u] = await sql`insert into auth.users (email) values ('otro@prueba.mx') returning id`;
    await expect(as(u!.id, (tx) => tx`select public.complete_onboarding('KAIRO_MX', '1990-01-01', 'X', '1234567890123456')`)).rejects.toThrow(/ocupado/);
    await expect(as(u!.id, (tx) => tx`select public.complete_onboarding('puto123', '1990-01-01', 'X', '1234567890123456')`)).rejects.toThrow(/no se permiten/);
    await expect(as(u!.id, (tx) => tx`select public.complete_onboarding('p.u.t.o', '1990-01-01', 'X', '1234567890123456')`)).rejects.toThrow(/no se permiten/);
    await expect(as(u!.id, (tx) => tx`select public.complete_onboarding('P0k3m0n_mx', '1990-01-01', 'X', '1234567890123456')`)).rejects.toThrow(/marcas/);
    await expect(as(u!.id, (tx) => tx`select public.complete_onboarding('juez_ana', '1990-01-01', 'X', '1234567890123456')`)).rejects.toThrow(/reservado/);
    await expect(as(u!.id, (tx) => tx`select public.complete_onboarding('pu', '1990-01-01', 'X', '1234567890123456')`)).rejects.toThrow(/3 a 16/);
    // Un ".mx" en el usuario es normal; en las notas de un torneo sí cuenta como enlace.
    expect((await sql`select public._text_issue('nebula.mx', 'usuario') as i`)[0]!.i).toBeNull();
    expect((await sql`select public._text_issue('visita tcg.mx', 'texto') as i`)[0]!.i).toBe("contacto");
    expect((await sql`select public._text_issue('pepe@mail.com', 'usuario') as i`)[0]!.i).toBe("contacto");
  });

  it("los datos privados solo los ve su dueño", async () => {
    const a = await newUser("priv_a");
    await newUser("priv_b");
    const rows = await as(a, (tx) => tx`select user_id from public.profile_private`);
    expect(rows.map((r) => r.user_id)).toEqual([a]);
  });
});

describe("torneo en vivo: suizo + top 4", () => {
  let org: string;
  let tid: string;
  const players: string[] = [];

  it("juega de la inscripción a los resultados", async () => {
    org = await newUser("bets");
    await sql`insert into public.platform_roles (user_id, role) values (${org}, 'superadmin')`;
    for (let i = 0; i < 9; i++) players.push(await newUser(`jugador${i}`));

    tid = (await as(org, (tx) => tx`select public.create_tournament(${sql.json({
      name: "Copa Nocturna", category: "comunitario", format: "swiss_topcut", swiss_rounds: 3, top_cut: 4,
      swiss_best_of: 1, top_best_of: 3, starts_at: new Date(Date.now() + 10 * 60_000).toISOString(),
    })}) as id`))[0]!.id;
    expect(await as(org, (tx) => tx`select public.publish_tournament(${tid}) as s`)).toEqual([{ s: "registration" }]);

    for (const p of players) {
      await as(p, (tx) => tx`select public.register(${tid})`);
      await as(p, (tx) => tx`select public.checkin(${tid})`);
    }
    // Un jugador no puede empezar el torneo.
    await expect(startTournament(sql, tid, players[0]!)).rejects.toThrow(/staff/);
    await startTournament(sql, tid, org);

    // 9 jugadores: 4 mesas y un bye ya confirmado.
    const r1 = await sql`select * from public.matches where tournament_id = ${tid}`;
    expect(r1.length).toBe(5);
    expect(r1.filter((m) => m.b === null && m.status === "confirmed").length).toBe(1);

    // La contraseña solo la ven los dos jugadores de la mesa.
    const m1 = r1.find((m) => m.b !== null)!;
    const [ra] = await sql`select user_id from public.registrations where id = ${m1.a}`;
    expect((await as(ra!.user_id, (tx) => tx`select password from public.match_secrets where match_id = ${m1.id}`)).length).toBe(1);
    const others = await sql`select user_id from public.registrations where tournament_id = ${tid} and id not in (${m1.a}, ${m1.b})`;
    expect((await as(others[0]!.user_id, (tx) => tx`select password from public.match_secrets where match_id = ${m1.id}`)).length).toBe(0);

    // No se empareja con mesas pendientes.
    await expect(nextRound(sql, tid, org)).rejects.toThrow(/Faltan/);

    const strength = (u: string) => players.indexOf(u);
    for (let round = 0; round < 3; round++) {
      await playRound(tid, (a, b) => (strength(a) < strength(b) ? "a" : "b"));
      await nextRound(sql, tid, org);
    }
    const [t] = await sql`select * from public.tournaments where id = ${tid}`;
    expect(t!.stage).toBe("top");
    // Top 4: semifinal y final.
    await playRound(tid, (a, b) => (strength(a) < strength(b) ? "a" : "b"));
    await nextRound(sql, tid, org);
    await playRound(tid, (a, b) => (strength(a) < strength(b) ? "a" : "b"));
    await nextRound(sql, tid, org);

    const [done] = await sql`select status from public.tournaments where id = ${tid}`;
    expect(done!.status).toBe("finished");
    const results = await sql`select r.*, p.username from public.results r join public.profiles p on p.id = r.user_id where tournament_id = ${tid} order by placement`;
    expect(results.map((r) => r.placement)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(results[0]!.username).toBe("jugador0");
    expect(results[0]!.new_medals).toEqual([]);
    expect(results[0]!.pr_delta).toBeGreaterThan(0);
    const [ps] = await sql`select pr, medals from public.player_seasons where user_id = ${players[0]} and season_id = 1`;
    expect(ps!.pr).toBe(results[0]!.pr_delta);
    // Las medallas de logros ya no se entregan: cada torneo da su medalla, numerada por lugar final.
    expect((await sql`select 1 from public.titles where user_id = ${players[0]}`).length).toBe(0);
    const md = await sql`select m.*, p.username from public.medals m join public.profiles p on p.id = m.user_id where tournament_id = ${tid} order by edition`;
    expect(md.map((m) => m.tier)).toEqual(["campeon", "top", "top", "top", "participante", "participante", "participante", "participante", "participante"]);
    expect(md[0]).toMatchObject({ username: "jugador0", kind: "torneo", name: "Copa Nocturna", edition: 1, total: 9, placement: 1, season_id: 1 });
    expect(md[0]!.spec).toMatchObject({ base: "rombo", gems: "una", ribbon: null, tier: "campeon", top: 4, special: false });
    const n0 = await sql`select body from public.notifications where user_id = ${players[0]} and kind = 'resultado'`;
    expect(n0[0]!.body).toMatch(/Medalla campeón/);
  });

  it("disputa: reportes distintos abren un caso y el juez decide", async () => {
    const id = (await as(org, (tx) => tx`select public.create_tournament(${sql.json({
      name: "Reta rápida", category: "casual", format: "swiss", swiss_rounds: 1, starts_at: new Date(Date.now() + 5 * 60_000).toISOString(),
    })}) as id`))[0]!.id;
    await as(org, (tx) => tx`select public.publish_tournament(${id})`);
    for (const p of players.slice(0, 2)) {
      await as(p, (tx) => tx`select public.register(${id})`);
      await as(p, (tx) => tx`select public.checkin(${id})`);
    }
    await startTournament(sql, id, org);
    const [m] = await sql`select m.*, ra.user_id ua, rb.user_id ub from public.matches m
      join public.registrations ra on ra.id = m.a join public.registrations rb on rb.id = m.b where m.tournament_id = ${id}`;
    await as(m!.ua, (tx) => tx`select public.report_result(${m!.id}, 1, 0, 0)`);
    const [r] = await as(m!.ub, (tx) => tx`select public.report_result(${m!.id}, 1, 0, 0) as s`);
    expect(r!.s).toBe("disputed");
    const [c] = await sql`select * from public.cases where match_id = ${m!.id}`;
    expect(c!.kind).toBe("marcador");
    // El staff recibe aviso del caso aunque nadie haya tocado "Llamar juez".
    const [aviso] = await sql`select title, link from public.notifications where user_id = ${org} and link like ${"%/casos/" + c!.id}`;
    expect(aviso!.title).toMatch(/disputa de marcador/);
    await expect(as(org, (tx) => tx`select public.resolve_case(${c!.id}, 'x')`)).rejects.toThrow(/resultado/);
    await as(org, (tx) => tx`select public.staff_set_result(${m!.id}, 1, 0, 0, false, 'Captura del juego 1')`);
    // Poner el resultado cierra el caso de marcador; cerrarlo otra vez avisa que ya está resuelto.
    const [closed] = await sql`select status, resolution from public.cases where id = ${c!.id}`;
    expect(closed).toMatchObject({ status: "resolved", resolution: "El juez puso el resultado: Captura del juego 1" });
    await expect(as(org, (tx) => tx`select public.resolve_case(${c!.id}, 'Gana con la captura')`)).rejects.toThrow(/ya está resuelto/);
    await nextRound(sql, id, org);
    const [t] = await sql`select status from public.tournaments where id = ${id}`;
    expect(t!.status).toBe("finished");
    // Casual: no da PR.
    const res = await sql`select pr_delta from public.results where tournament_id = ${id}`;
    expect(res.every((x) => x.pr_delta === 0)).toBe(true);
  });
});

describe("torneo por ventana", () => {
  it("empieza solo, aplica el plazo y avanza", async () => {
    const org = (await sql`select id from public.profiles where username = 'bets'`)[0]!.id;
    const ps = (await sql`select id from public.profiles where username like 'jugador%' order by username limit 4`).map((r) => r.id);
    const id = (await as(org, (tx) => tx`select public.create_tournament(${sql.json({
      name: "Liga Valle", category: "comunitario", format: "swiss", swiss_rounds: 2,
      pace: { kind: "ventana", windowHours: 24 }, starts_at: new Date(Date.now() + 60 * 60_000).toISOString(),
    })}) as id`))[0]!.id;
    await as(org, (tx) => tx`select public.publish_tournament(${id})`);
    for (const p of ps) await as(p, (tx) => tx`select public.register(${id})`);

    const later = Date.now() + 2 * 3_600_000;
    let rep = await tick(sql, later);
    expect(rep.started).toBe(1);
    const ms = await sql`select m.*, ra.user_id ua, rb.user_id ub from public.matches m
      join public.registrations ra on ra.id = m.a join public.registrations rb on rb.id = m.b where m.tournament_id = ${id} order by table_no`;
    // Mesa 1: solo A marcó disponibilidad → gana A al vencer el plazo. Mesa 2: nadie hizo nada → derrota doble.
    await as(ms[0]!.ua, (tx) => tx`select public.set_availability(${ms[0]!.id}, array[now() + interval '3 hours']::timestamptz[])`);
    rep = await tick(sql, later + 25 * 3_600_000);
    expect(rep.resolved).toBe(2);
    expect(rep.advanced).toBe(1);
    const after = await sql`select table_no, games_a, games_b, double_loss, confirmed_how from public.matches where id in ${sql([ms[0]!.id, ms[1]!.id])} order by table_no`;
    expect(after[0]).toMatchObject({ games_a: 1, games_b: 0, confirmed_how: "plazo" });
    expect(after[1]).toMatchObject({ double_loss: true, confirmed_how: "plazo" });
    // Quien no se presentó sale del torneo: solo queda A y el torneo termina.
    const regs = await sql`select user_id, status from public.registrations where tournament_id = ${id}`;
    expect(regs.filter((r) => r.status === "dropped").length).toBe(3);
    expect(regs.find((r) => r.user_id === ms[0]!.ua)!.status).toBe("checked_in");
    const [t] = await sql`select status from public.tournaments where id = ${id}`;
    expect(t!.status).toBe("finished");
  });
});

describe("horarios por mesa", () => {
  it("cada mesa sale con hora (común o base), con invitación de calendario y ausencia desde esa hora", async () => {
    const org = (await sql`select id from public.profiles where username = 'bets'`)[0]!.id;
    const starts = Date.now() + 60 * 60_000;
    const id = (await as(org, (tx) => tx`select public.create_tournament(${sql.json({
      name: "Copa Horarios", category: "casual", format: "swiss", swiss_rounds: 1, noshow_minutes: 15,
      pace: { kind: "ventana", windowHours: 24, fixed: true, playAt: "20:00" }, starts_at: new Date(starts).toISOString(),
    })}) as id`))[0]!.id as string;
    await as(org, (tx) => tx`select public.publish_tournament(${id})`);
    const us: string[] = [];
    for (let i = 0; i < 4; i++) {
      const u = await newUser(`hora${i}`);
      us.push(u);
      await as(u, (tx) => tx`select public.register(${id})`);
    }
    // Hora base inválida: no se guarda.
    await expect(sql`update public.tournaments set pace = pace || '{"playAt":"8pm"}' where id = ${id}`).rejects.toThrow(/play_at/);
    // hora0 y hora1 comparten un bloque 3 h después del inicio; hora2 marcó otro; hora3 nada.
    const common = new Date(Math.ceil((starts + 3 * 3_600_000) / 3_600_000) * 3_600_000);
    await as(us[0]!, (tx) => tx`select public.set_tournament_availability(${id}, ${[common.toISOString()]}::timestamptz[])`);
    await as(us[1]!, (tx) => tx`select public.set_tournament_availability(${id}, ${[common.toISOString(), new Date(common.getTime() + 3_600_000).toISOString()]}::timestamptz[])`);
    await as(us[2]!, (tx) => tx`select public.set_tournament_availability(${id}, ${[new Date(common.getTime() + 5 * 3_600_000).toISOString()]}::timestamptz[])`);
    // Solo veo mi disponibilidad, y sin inscripción no se puede marcar.
    expect((await as(us[0]!, (tx) => tx`select user_id from public.tournament_availability`)).map((r) => r.user_id)).toEqual([us[0]]);
    const outsider = await newUser("hora_fuera");
    await expect(as(outsider, (tx) => tx`select public.set_tournament_availability(${id}, ${[common.toISOString()]}::timestamptz[])`)).rejects.toThrow(/inscríbete/);

    await sql`update public.tournaments set starts_at = now() where id = ${id}`;
    const rep = await tick(sql);
    expect(rep.started).toBe(1);
    const ms = await sql`select m.*, ra.user_id ua, rb.user_id ub from public.matches m
      join public.registrations ra on ra.id = m.a join public.registrations rb on rb.id = m.b where m.tournament_id = ${id} order by table_no`;
    expect(ms.length).toBe(2);
    // El suizo juntó a quienes comparten horario y esa mesa quedó a esa hora; la otra a la hora base.
    const together = ms.find((m) => [m.ua, m.ub].includes(us[0]) )!;
    expect([together.ua, together.ub].sort()).toEqual([us[0], us[1]].sort());
    expect(new Date(together.scheduled_at).getTime()).toBe(common.getTime());
    const other = ms.find((m) => m.id !== together.id)!;
    const local = new Intl.DateTimeFormat("es-MX", { timeZone: "America/Mexico_City", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(other.scheduled_at));
    expect(local).toBe("20:00");
    expect(ms.every((m) => m.status === "scheduled")).toBe(true);
    // Invitación de calendario a los 4 y evento en el registro de la mesa.
    const inv = await sql`select ref from public.email_outbox where kind = 'partida' and ref like ${together.id + ":%"}`;
    expect(inv.map((r) => r.ref)).toEqual([`${together.id}:0`, `${together.id}:0`]);
    expect((await sql`select data->>'origen' o from public.match_events where match_id = ${together.id} and kind = 'hora_fijada'`)[0]!.o).toBe("comun");

    // Cambio de hora acordado: misma invitación con secuencia 1.
    const later = new Date(new Date(together.scheduled_at).getTime() + 3_600_000).toISOString();
    await as(together.ua, (tx) => tx`select public.propose_time(${together.id}, ${later}::timestamptz)`);
    await as(together.ub, (tx) => tx`select public.accept_time(${together.id})`);
    expect((await sql`select cal_seq from public.matches where id = ${together.id}`)[0]!.cal_seq).toBe(1);
    expect((await sql`select count(*)::int n from public.email_outbox where kind = 'partida' and ref = ${together.id + ":1"}`)[0]!.n).toBe(2);

    // Ausencia desde la hora fijada: una llegada de horas antes no cuenta.
    await sql`update public.matches set scheduled_at = now() - interval '20 minutes', a_checkin_at = now() - interval '3 hours', b_checkin_at = null where id = ${other.id}`;
    await expect(as(other.ua, (tx) => tx`select public.claim_no_show(${other.id})`)).rejects.toThrow(/30 minutos antes/);
    await as(other.ua, (tx) => tx`select public.table_checkin(${other.id})`);
    await sql`update public.matches set scheduled_at = now() - interval '10 minutes' where id = ${other.id}`;
    await expect(as(other.ua, (tx) => tx`select public.claim_no_show(${other.id})`)).rejects.toThrow(/Todavía no/);
    await sql`update public.matches set scheduled_at = now() - interval '16 minutes', a_checkin_at = now() - interval '20 minutes' where id = ${other.id}`;
    await as(other.ua, (tx) => tx`select public.claim_no_show(${other.id})`);
    expect((await sql`select confirmed_how from public.matches where id = ${other.id}`)[0]!.confirmed_how).toBe("ausencia");
  });
});

describe("asistencia", () => {
  async function liveTournament(org: string, name: string, capacity: number) {
    const id = (await as(org, (tx) => tx`select public.create_tournament(${sql.json({
      name, category: "casual", format: "swiss", swiss_rounds: 1, capacity,
      starts_at: new Date(Date.now() + 10 * 60_000).toISOString(),
    })}) as id`))[0]!.id as string;
    await as(org, (tx) => tx`select public.publish_tournament(${id})`);
    return id;
  }

  it("la falta cuenta, la lista de espera presente entra y el ausente de mesa sale", async () => {
    const org = (await sql`select id from public.profiles where username = 'bets'`)[0]!.id;
    const ps: string[] = [];
    for (let i = 0; i < 4; i++) ps.push(await newUser(`asis${i}`));
    const id = await liveTournament(org, "Copa Asistencia", 2);
    for (const p of ps) await as(p, (tx) => tx`select public.register(${id})`);
    const st = async () => Object.fromEntries((await sql`select user_id, status from public.registrations where tournament_id = ${id}`).map((r) => [r.user_id, r.status]));
    expect(Object.values(await st()).sort()).toEqual(["registered", "registered", "waitlist", "waitlist"]);

    await as(ps[0]!, (tx) => tx`select public.checkin(${id})`);
    expect((await as(ps[2]!, (tx) => tx`select public.checkin(${id}) as s`))[0]!.s).toBe("waitlist");
    await startTournament(sql, id, org);
    const s = await st();
    expect([s[ps[0]!], s[ps[1]!], s[ps[2]!], s[ps[3]!]]).toEqual(["checked_in", "no_show", "checked_in", "removed"]);
    const [n] = await sql`select title from public.notifications where user_id = ${ps[1]!} order by id desc limit 1`;
    expect(n!.title).toMatch(/No hiciste check-in/);

    // El juez marca que asis2 no se presentó: gana asis0 y asis2 sale del torneo.
    const [m] = await sql`select m.id, m.a, m.b from public.matches m where m.tournament_id = ${id}`;
    const [absent] = await sql`select id from public.registrations where tournament_id = ${id} and user_id = ${ps[2]!}`;
    await as(org, (tx) => tx`select public.staff_no_show(${m!.id}, ${absent!.id})`);
    expect((await st())[ps[2]!]).toBe("dropped");
    const [done] = await sql`select status, winner from public.matches where id = ${m!.id}`;
    expect(done!.status).toBe("confirmed");
    expect(done!.winner).not.toBe(absent!.id);

    // Segunda falta de asis1 en la temporada: 7 días sin inscribirse.
    const id2 = await liveTournament(org, "Copa Asistencia 2", 4);
    await as(ps[1]!, (tx) => tx`select public.register(${id2})`);
    await as(ps[0]!, (tx) => tx`select public.register(${id2})`);
    await as(ps[3]!, (tx) => tx`select public.register(${id2})`);
    await as(ps[0]!, (tx) => tx`select public.checkin(${id2})`);
    await as(ps[3]!, (tx) => tx`select public.checkin(${id2})`);
    await startTournament(sql, id2, org);
    const id3 = await liveTournament(org, "Copa Asistencia 3", 4);
    await expect(as(ps[1]!, (tx) => tx`select public.register(${id3})`)).rejects.toThrow(/suspendida/);

    // El staff ve las faltas de cada inscrito.
    const att = await as(org, (tx) => tx`select * from public.tournament_attendance(${id2})`);
    expect(att.find((r) => r.user_id === ps[1]!)!.no_shows).toBe(2);
  });

  it("recuerda 24 h antes y al abrir el check-in, una sola vez", async () => {
    const org = (await sql`select id from public.profiles where username = 'bets'`)[0]!.id;
    const p = await newUser("recordar1");
    const id = (await as(org, (tx) => tx`select public.create_tournament(${sql.json({
      name: "Copa Recordatorio", category: "casual", format: "swiss", swiss_rounds: 1,
      starts_at: new Date(Date.now() + 5 * 3_600_000).toISOString(),
    })}) as id`))[0]!.id;
    await as(org, (tx) => tx`select public.publish_tournament(${id})`);
    await as(p, (tx) => tx`select public.register(${id})`);
    expect((await sql`select public._tournament_reminders() as n`)[0]!.n).toBeGreaterThanOrEqual(1);
    const [n] = await sql`select title from public.notifications where user_id = ${p} order by id desc limit 1`;
    expect(n!.title).toMatch(/^Hoy a las|^Mañana a las/);
    const before = (await sql`select count(*)::int c from public.notifications where user_id = ${p}`)[0]!.c;
    await sql`select public._tournament_reminders()`;
    expect((await sql`select count(*)::int c from public.notifications where user_id = ${p}`)[0]!.c).toBe(before);
    // Al abrir el check-in.
    await sql`update public.tournaments set starts_at = now() + interval '10 minutes' where id = ${id}`;
    await sql`select public._tournament_reminders()`;
    const [c] = await sql`select title from public.notifications where user_id = ${p} order by id desc limit 1`;
    expect(c!.title).toMatch(/Abrió el check-in/);
  });
});

describe("cuentas inactivas y métricas", () => {
  it("solo el superadmin ve métricas", async () => {
    const org = (await sql`select id from public.profiles where username = 'bets'`)[0]!.id;
    const m = (await as(org, (tx) => tx`select public.platform_metrics() as m`))[0]!.m;
    expect(m.perfiles).toBeGreaterThan(5);
    expect(m).toHaveProperty("asistencia.faltas");
    const p = (await sql`select id from public.profiles where username = 'jugador1'`)[0]!.id;
    await expect(as(p, (tx) => tx`select public.platform_metrics()`)).rejects.toThrow(/superadmin/);
  });

  it("borra registros sin terminar, avisa por inactividad y borra sin romper torneos", async () => {
    const [half] = await sql`insert into auth.users (email, created_at) values ('mitad@prueba.mx', now() - interval '10 days') returning id`;
    const old = await newUser("viejo1");
    const [reg] = await sql`select id from public.registrations limit 1`;
    await sql`update public.registrations set user_id = ${old}, created_at = now() - interval '14 months' where id = ${reg!.id}`;
    await sql`update public.profiles set created_at = now() - interval '14 months', last_seen_at = now() - interval '13 months' where id = ${old}`;
    let r = (await sql`select public._cleanup_accounts() as r`)[0]!.r;
    expect(r.sin_terminar).toBe(1);
    expect((await sql`select 1 from auth.users where id = ${half!.id}`).length).toBe(0);
    expect((await sql`select inactive_warned_at from public.profiles where id = ${old}`)[0]!.inactive_warned_at).not.toBeNull();
    // Si vuelve a entrar, se cancela el aviso.
    await as(old, (tx) => tx`select public.touch_seen()`);
    expect((await sql`select inactive_warned_at from public.profiles where id = ${old}`)[0]!.inactive_warned_at).toBeNull();
    // Si no vuelve en 30 días, se borra y su inscripción queda como "Jugador eliminado".
    await sql`update public.profiles set last_seen_at = now() - interval '14 months', inactive_warned_at = now() - interval '31 days' where id = ${old}`;
    r = (await sql`select public._cleanup_accounts() as r`)[0]!.r;
    expect(r.borradas).toBe(1);
    const [after] = await sql`select user_id, guest_name from public.registrations where id = ${reg!.id}`;
    expect(after).toMatchObject({ user_id: null, guest_name: "Jugador eliminado" });
  });
});

describe("nombres y textos", () => {
  let org: string, admin: string;
  const base = { category: "casual", format: "swiss", swiss_rounds: 1, starts_at: new Date(Date.now() + 86_400_000).toISOString(), pace: { kind: "en_vivo" } };
  const create = (uid: string, extra: Record<string, unknown>) =>
    as(uid, (tx) => tx`select public.create_tournament(${sql.json({ ...base, ...extra } as never)}) as id`);
  beforeAll(async () => {
    org = await newUser("org_nombres");
    admin = await newUser("adm_nombres");
    await sql`insert into public.platform_roles (user_id, role) values (${org}, 'organizer'), (${admin}, 'superadmin')`;
  });

  it("Pokémon se permite en el club pero no en el torneo; nada de contacto ni groserías", async () => {
    await expect(create(org, { name: "Copa Pokémon León" })).rejects.toThrow(/nombre del torneo no puede usar marcas/);
    await expect(create(org, { name: "Regional Bajío" })).rejects.toThrow(/parecer oficial/);
    await expect(create(org, { name: "Copa León", club: "Club Nintendo" })).rejects.toThrow(/club no puede usar marcas/);
    await expect(create(org, { name: "Copa León", notes: "Dudas al 55 1234 5678" })).rejects.toThrow(/teléfonos/);
    await expect(create(org, { name: "Copa León", prize_list: [{ place: "1", kind: "otro", detail: "un pinche premio" }] })).rejects.toThrow(/detalle de un premio/);
    const [t] = await create(org, { name: "Copa León", club: "Pokémon León", notes: "Inicio 18:30, 3 rondas. Pase premium de Pokémon TCG Pocket al 1er lugar." });
    expect(t!.id).toBeTruthy();
    await expect(as(org, (tx) => tx`select public.set_announcement(${t!.id}, 'escríbanme por whatsapp')`)).rejects.toThrow(/anuncio/);
    await as(org, (tx) => tx`select public.publish_tournament(${t!.id})`);
    await expect(as(org, (tx) => tx`select public.add_guest(${t!.id}, 'Mierda')`)).rejects.toThrow(/nombre del invitado tiene palabras/);
    const [g] = await as(org, (tx) => tx`select public.add_guest(${t!.id}, 'Juan Pérez') as id`);
    expect(g!.id).toBeTruthy();
  });

  it("el superadmin edita la lista, revisa nombres viejos y renombra", async () => {
    const [{ id }] = await create(org, { name: "Copa Tlaloc", club: "Los Tlalocs" });
    const [{ code }] = await sql`select code from public.tournaments where id = ${id}`;
    await expect(as(org, (tx) => tx`select public.admin_add_term('tlaloc', 'marca', '{torneo,club}', false)`)).rejects.toThrow(/superadmin/);
    await as(admin, (tx) => tx`select public.admin_add_term('tlaloc', 'marca', '{torneo,club}', false)`);
    const flagged = await as(admin, (tx) => tx`select * from public.admin_flagged_names()`);
    expect(flagged.map((f) => f.value)).toEqual(expect.arrayContaining(["Copa Tlaloc", "Los Tlalocs"]));
    await as(admin, (tx) => tx`select public.admin_rename_tournament(${code}, 'Copa del Valle')`);
    const n = await as(admin, (tx) => tx`select public.admin_rename_club('los tlalocs', 'Los del Valle') as n`);
    expect(n[0]!.n).toBe(1);
    const [after] = await sql`select name, club from public.tournaments where id = ${id}`;
    expect(after).toMatchObject({ name: "Copa del Valle", club: "Los del Valle" });
    const notes = await sql`select title from public.notifications where user_id = ${org} and kind = 'moderacion'`;
    expect(notes.length).toBe(2);
    const terms = await as(org, (tx) => tx`select count(*)::int as n from public.blocked_terms`);
    expect(terms[0]!.n).toBe(0);
    const [{ tid }] = await as(admin, (tx) => tx`select id as tid from public.blocked_terms where norm = 'tlaloc'`);
    await as(admin, (tx) => tx`select public.admin_remove_term(${tid})`);
    expect((await as(admin, (tx) => tx`select public.admin_test_text('Copa Tlaloc', 'torneo') as r`))[0]!.r).toBeNull();
  });
});

describe("invitaciones personales", () => {
  it("el enlace personal da lugar, el general solo espera y el staff reacomoda", async () => {
    const org = (await sql`select id from public.profiles where username = 'bets'`)[0]!.id;
    const ps: string[] = [];
    for (let i = 0; i < 5; i++) ps.push(await newUser(`inv${i}`));
    const id = (await as(org, (tx) => tx`select public.create_tournament(${sql.json({
      name: "Copa Invitados", category: "casual", format: "swiss", swiss_rounds: 1, capacity: 3, invite_only: true,
      starts_at: new Date(Date.now() + 3 * 3_600_000).toISOString(),
    })}) as id`))[0]!.id as string;
    // Se pueden preparar en borrador, pero no más que el cupo.
    await expect(as(org, (tx) => tx`select public.create_invites(${id}, ${["A", "B", "C", "D"]})`)).rejects.toThrow(/Solo quedan 3/);
    await as(org, (tx) => tx`select public.create_invites(${id}, ${["Dave", "Ana"]})`);
    const inv = async () => await sql`select id, token, label, status, used_by from public.tournament_invites where tournament_id = ${id} order by label`;
    const [ana, dave] = await inv();
    await expect(as(ps[0]!, (tx) => tx`select public.claim_invite(${dave!.token})`)).rejects.toThrow(/todavía no se publica/);
    await as(org, (tx) => tx`select public.publish_tournament(${id})`);
    const st = async () => Object.fromEntries((await sql`select user_id, status from public.registrations where tournament_id = ${id}`).map((r) => [r.user_id, r.status]));

    // Enlace general: lista de espera aunque haya lugar.
    expect((await as(ps[4]!, (tx) => tx`select public.register(${id}) as s`))[0]!.s).toBe("waitlist");
    // Enlace personal: lugar seguro, una sola vez; la misma persona puede abrirlo de nuevo.
    expect((await as(ps[0]!, (tx) => tx`select public.claim_invite(${dave!.token}) as c`))[0]!.c).toBeTruthy();
    expect((await as(ps[0]!, (tx) => tx`select public.claim_invite(${dave!.token}) as c`))[0]!.c).toBeTruthy();
    await expect(as(ps[1]!, (tx) => tx`select public.claim_invite(${dave!.token})`)).rejects.toThrow(/otra persona/);
    expect((await as(ps[1]!, (tx) => tx`select public.invite_info(${dave!.token}) as i`))[0]!.i.state).toBe("used");
    expect((await sql`select public.invite_info(${ana!.token}) as i`)[0]!.i).toMatchObject({ state: "open", label: "Ana" });
    // Quien ya está en espera puede usar una invitación y sube.
    await as(ps[4]!, (tx) => tx`select public.claim_invite(${ana!.token})`);
    expect((await st())[ps[4]!]).toBe("registered");
    // Al organizador le llega quién usó cada invitación.
    expect((await sql`select count(*)::int n from public.notifications where user_id = ${org} and title = 'Invitación usada'`)[0]!.n).toBe(2);

    // Lugares: 2 usados + 1 libre. Dar lugar a alguien de la espera llena el cupo.
    await as(ps[2]!, (tx) => tx`select public.register(${id})`);
    await as(ps[3]!, (tx) => tx`select public.register(${id})`);
    const reg = async (u: string) => (await sql`select id from public.registrations where tournament_id = ${id} and user_id = ${u}`)[0]!.id;
    await as(org, async (tx) => tx`select public.staff_move(${await reg(ps[2]!)}, 'registered')`);
    await expect(as(org, async (tx) => tx`select public.staff_move(${await reg(ps[3]!)}, 'registered')`)).rejects.toThrow(/No hay lugar libre/);
    await expect(as(ps[2]!, async (tx) => tx`select public.staff_move(${await reg(ps[3]!)}, 'registered')`)).rejects.toThrow(/staff/);
    // Cancelar una invitación usada manda a esa persona a espera; luego ya hay lugar.
    await as(org, (tx) => tx`select public.cancel_invite(${dave!.id})`);
    expect((await st())[ps[0]!]).toBe("waitlist");
    await as(org, async (tx) => tx`select public.staff_move(${await reg(ps[3]!)}, 'registered')`);
    // Si alguien con lugar se va, en torneos con invitación el lugar no se llena solo.
    await as(ps[3]!, (tx) => tx`select public.unregister(${id})`);
    expect((await st())[ps[0]!]).toBe("waitlist");
    await as(org, (tx) => tx`select public.create_invites(${id}, ${["Luis"]})`);

    // Abre el check-in: ya no se mueve nada y la invitación sin usar vence.
    await sql`update public.tournaments set starts_at = now() + interval '10 minutes' where id = ${id}`;
    const luis = (await inv()).find((i) => i.label === "Luis")!;
    await expect(as(ps[1]!, (tx) => tx`select public.claim_invite(${luis.token})`)).rejects.toThrow(/venció/);
    await expect(as(org, async (tx) => tx`select public.staff_move(${await reg(ps[2]!)}, 'waitlist')`)).rejects.toThrow(/check-in ya abrió/);
    await expect(as(org, (tx) => tx`select public.create_invites(${id}, ${["Otro"]})`)).rejects.toThrow(/check-in ya abrió/);
    // Los de espera que hacen check-in toman los lugares libres al empezar.
    for (const u of [ps[2]!, ps[4]!, ps[0]!]) await as(u, (tx) => tx`select public.checkin(${id})`);
    await startTournament(sql, id, org);
    const s = await st();
    expect([s[ps[0]!], s[ps[2]!], s[ps[4]!]]).toEqual(["checked_in", "checked_in", "checked_in"]);
    expect((await inv()).find((i) => i.label === "Luis")!.status).toBe("expired");
  });
});

describe("eliminar torneos", () => {
  it("solo el organizador borra borradores o cancelados que nunca se jugaron", async () => {
    const org = (await sql`select id from public.profiles where username = 'bets'`)[0]!.id;
    const otro = await newUser("ajeno1");
    const nuevo = async (name: string) => (await as(org, (tx) => tx`select public.create_tournament(${sql.json({
      name, category: "casual", format: "swiss", swiss_rounds: 1, capacity: 8,
      starts_at: new Date(Date.now() + 3 * 3_600_000).toISOString(),
    })}) as id`))[0]!.id as string;
    const existe = async (id: string) => (await sql`select count(*)::int as n from public.tournaments where id = ${id}`)[0]!.n === 1;

    // Borrador: se elimina, pero no lo puede eliminar alguien que no es su organizador.
    const borrador = await nuevo("Borrador Uno");
    await expect(as(otro, (tx) => tx`select public.delete_tournament(${borrador})`)).rejects.toThrow(/Solo el organizador/);
    await as(org, (tx) => tx`select public.delete_tournament(${borrador})`);
    expect(await existe(borrador)).toBe(false);

    // Publicado: hay que cancelarlo primero; luego se elimina con sus inscripciones y avisos.
    const publicado = await nuevo("Copa Cancelada");
    await as(org, (tx) => tx`select public.publish_tournament(${publicado})`);
    await as(otro, (tx) => tx`select public.register(${publicado})`);
    await expect(as(org, (tx) => tx`select public.delete_tournament(${publicado})`)).rejects.toThrow(/Cancélalo primero/);
    await as(org, (tx) => tx`select public.cancel_tournament(${publicado})`);
    const [{ code }] = await sql`select code from public.tournaments where id = ${publicado}`;
    expect((await sql`select count(*)::int as n from public.notifications where link = ${"/torneo/" + code}`)[0]!.n).toBeGreaterThan(0);
    await as(org, (tx) => tx`select public.delete_tournament(${publicado})`);
    expect(await existe(publicado)).toBe(false);
    expect((await sql`select count(*)::int as n from public.registrations where tournament_id = ${publicado}`)[0]!.n).toBe(0);
    expect((await sql`select count(*)::int as n from public.notifications where link = ${"/torneo/" + code}`)[0]!.n).toBe(0);
    expect((await sql`select count(*)::int as n from public.audit_log where action = 'Eliminó el torneo' and detail->>'codigo' = ${code}`)[0]!.n).toBe(1);

    // Uno que ya tuvo rondas se queda aunque esté cancelado.
    const jugado = await nuevo("Copa Jugada");
    await as(org, (tx) => tx`select public.publish_tournament(${jugado})`);
    const p2 = await newUser("ajeno2");
    for (const u of [otro, p2]) {
      await as(u, (tx) => tx`select public.register(${jugado})`);
      await sql`update public.registrations set status = 'checked_in' where tournament_id = ${jugado} and user_id = ${u}`;
    }
    await startTournament(sql, jugado, org);
    await as(org, (tx) => tx`select public.cancel_tournament(${jugado})`);
    await expect(as(org, (tx) => tx`select public.delete_tournament(${jugado})`)).rejects.toThrow(/historial/);
    expect(await existe(jugado)).toBe(true);
  });
});

describe("correos", () => {
  it("al crear la cuenta se forma la bienvenida una sola vez, con espera", async () => {
    const u = await newUser("correo1");
    const rows = await sql`select kind, status, send_after > now() + interval '2 minutes' as espera from public.email_outbox where user_id = ${u}`;
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ kind: "bienvenida", status: "pending", espera: true });
    // Nadie de la app la ve.
    expect(await as(u, (tx) => tx`select * from public.email_outbox`).catch((e) => String(e))).toMatch(/permission denied/);
  });
});

describe("buscador de jugadores", () => {
  it("sugiere por inicio y luego por contenido, solo al staff y sin cuentas por borrar", async () => {
    const org = (await sql`select id from public.profiles where username = 'bets'`)[0]!.id;
    const a = await newUser("Elenita"); await newUser("Mikelo"); const gone = await newUser("Elvis9");
    await sql`update public.profiles set deleting_at = now() + interval '7 days' where id = ${gone}`;
    const rows = await as(org, (tx) => tx`select username, role, rank_index from public.search_players('el')`);
    const names = rows.map((r) => r.username);
    expect(names.indexOf("Elenita")).toBeLessThan(names.indexOf("Mikelo"));
    expect(names).not.toContain("Elvis9");
    expect(rows[0]!.rank_index).toBeTypeOf("number");
    // Muy corto o con caracteres raros: nada.
    expect(await as(org, (tx) => tx`select * from public.search_players('e')`)).toHaveLength(0);
    expect(await as(org, (tx) => tx`select * from public.search_players('e%')`)).toHaveLength(0);
    // Un jugador sin rol no puede recorrer la lista.
    await expect(as(a, (tx) => tx`select * from public.search_players('el')`)).rejects.toThrow(/Solo el staff/);
    // En un torneo marca quién ya es staff.
    const id = (await as(org, (tx) => tx`select public.create_tournament(${sql.json({
      name: "Copa Buscador", category: "casual", format: "swiss", swiss_rounds: 1, starts_at: new Date(Date.now() + 3 * 3_600_000).toISOString(),
    })}) as id`))[0]!.id;
    await as(org, (tx) => tx`select public.add_staff(${id}, 'Elenita', 'judge')`);
    const [j] = await as(org, (tx) => tx`select role from public.search_players('elen', ${id})`);
    expect(j!.role).toBe("judge");
  });
});

describe("correos recurrentes", () => {
  const H = 3_600_000;
  const outbox = (u: string, kind: string) => sql`select ref, status from public.email_outbox where user_id = ${u} and kind = ${kind} order by id`;

  it("recordatorio de mazo: 24 h y 3 h antes, una vez cada uno, y nada si ya lo subió", async () => {
    const org = (await sql`select id from public.profiles where username = 'bets'`)[0]!.id;
    const start = new Date(Date.now() + 20 * H);
    const id = (await as(org, (tx) => tx`select public.create_tournament(${sql.json({
      name: "Copa Mazo", category: "casual", format: "swiss", swiss_rounds: 1, deck_policy: "fijo", starts_at: start.toISOString(),
    })}) as id`))[0]!.id as string;
    await as(org, (tx) => tx`select public.publish_tournament(${id})`);
    const [sin, con] = [await newUser("mazo1"), await newUser("mazo2")];
    for (const u of [sin, con]) await as(u, (tx) => tx`select public.register(${id})`);
    await as(con, (tx) => tx`select public.declare_deck(${id}, 0, 'Control', ${`${id}/${con}/x.jpg`})`);

    await sql`select public._deck_reminders()`;
    expect(await sql`select public._deck_reminders() as n`).toEqual([{ n: 0 }]); // no repite
    expect((await outbox(sin, "mazo")).map((r) => r.ref)).toEqual([`${id}:24h`]);
    expect(await outbox(con, "mazo")).toHaveLength(0);
    expect((await sql`select title from public.notifications where user_id = ${sin} and link like '%/mazo'`)[0]!.title).toMatch(/Falta tu mazo/);
    // A 2 h del inicio sale el de 3 h.
    await sql`select public._deck_reminders(${new Date(start.getTime() - 2 * H)})`;
    expect((await outbox(sin, "mazo")).map((r) => r.ref)).toEqual([`${id}:24h`, `${id}:3h`]);
  });

  it("hoy hay torneo: desde las 10:00 de México, a quien no está inscrito ni es staff y no se dio de baja", async () => {
    const org = (await sql`select id from public.profiles where username = 'bets'`)[0]!.id;
    // Torneo a las 20:00 de un día; probamos a las 09:00 y a las 12:00 de ese día (hora de México = UTC-6).
    const day = new Date(Date.now() + 3 * 24 * H).toISOString().slice(0, 10);
    const id = (await as(org, (tx) => tx`select public.create_tournament(${sql.json({
      name: "Copa Hoy", category: "casual", format: "swiss", swiss_rounds: 1, starts_at: `${day}T20:00:00-06:00`,
    })}) as id`))[0]!.id as string;
    await as(org, (tx) => tx`select public.publish_tournament(${id})`);
    const [fuera, dentro, baja] = [await newUser("hoy1"), await newUser("hoy2"), await newUser("hoy3")];
    await as(dentro, (tx) => tx`select public.register(${id})`);
    const [{ email_token }] = await sql`select email_token from public.profile_private where user_id = ${baja}`;
    expect(await sql`select public.unsubscribe_email(${email_token}) as ok`).toEqual([{ ok: true }]);

    expect(await sql`select public._today_mails(${`${day}T09:00:00-06:00`}) as n`).toEqual([{ n: 0 }]);
    await sql`select public._today_mails(${`${day}T12:00:00-06:00`})`;
    expect((await outbox(fuera, "hoy")).map((r) => r.ref)).toEqual([day]);
    expect(await outbox(dentro, "hoy")).toHaveLength(0);
    expect(await outbox(baja, "hoy")).toHaveLength(0);
    expect(await outbox(org, "hoy")).toHaveLength(0);
  });

  it("boletín: lunes, una vez por semana, solo si hay torneos abiertos en 7 días; la baja anónima funciona", async () => {
    const u = await newUser("boletin1");
    const monday = new Date(Date.now() + 2 * 24 * H);
    await sql`select public._weekly_digest(${monday})`;
    await sql`select public._weekly_digest(${monday})`;
    expect(await outbox(u, "boletin")).toHaveLength(1);
    const [{ email_token }] = await sql`select email_token from public.profile_private where user_id = ${u}`;
    // La baja funciona sin sesión y cancela lo que estaba en cola.
    await sql.begin(async (tx) => { await tx`set local role anon`; await tx`select public.unsubscribe_email(${email_token})`; });
    expect((await outbox(u, "boletin"))[0]!.status).toBe("skipped");
    expect((await sql`select notify->>'correos' as c from public.profile_private where user_id = ${u}`)[0]!.c).toBe("false");
  });
});

describe("avisos al staff", () => {
  it("entra, pide lugar, libera su lugar y sube mazo: el staff se entera; lo que hace el staff no le avisa", async () => {
    const org = (await sql`select id from public.profiles where username = 'bets'`)[0]!.id;
    const id = (await as(org, (tx) => tx`select public.create_tournament(${sql.json({
      name: "Copa Avisos", category: "casual", format: "swiss", swiss_rounds: 1, capacity: 2, deck_policy: "fijo",
      starts_at: new Date(Date.now() + 30 * 3_600_000).toISOString(),
    })}) as id`))[0]!.id as string;
    await as(org, (tx) => tx`select public.publish_tournament(${id})`);
    const avisos = async () => (await sql`select title from public.notifications where user_id = ${org} and title like ${"%Copa Avisos"} order by created_at, id`).map((r) => r.title.split(" en ")[0]);
    const [a, b, c] = [await newUser("aviso1"), await newUser("aviso2"), await newUser("aviso3")];
    await as(a, (tx) => tx`select public.register(${id})`);           // tiene lugar
    await as(c, (tx) => tx`select public.register(${id})`);           // último lugar
    await as(b, (tx) => tx`select public.register(${id})`);           // cupo lleno: espera
    await as(a, (tx) => tx`select public.declare_deck(${id}, 0, 'Control', ${`${id}/${a}/x.jpg`})`);
    await as(b, (tx) => tx`select public.unregister(${id})`);
    expect(await avisos()).toEqual(["Nuevo inscrito", "Nuevo inscrito", "Solicitud de lugar", "Mazo por revisar", "Baja"]);
    // El organizador inscribiéndose a sí mismo no se avisa a sí mismo.
    await as(org, (tx) => tx`select public.register(${id})`);
    expect(await avisos()).toHaveLength(5);
  });
});

describe("correo de check-in", () => {
  it("sale al abrir el check-in, una vez, solo a quien tiene lugar y no lo ha hecho", async () => {
    const org = (await sql`select id from public.profiles where username = 'bets'`)[0]!.id;
    const start = new Date(Date.now() + 26 * 3_600_000);
    const id = (await as(org, (tx) => tx`select public.create_tournament(${sql.json({
      name: "Copa Checkin", category: "casual", format: "swiss", swiss_rounds: 1, starts_at: start.toISOString(),
    })}) as id`))[0]!.id as string;
    await as(org, (tx) => tx`select public.publish_tournament(${id})`);
    const [a, b] = [await newUser("chk1"), await newUser("chk2")];
    for (const u of [a, b]) await as(u, (tx) => tx`select public.register(${id})`);
    await sql`update public.registrations set status = 'checked_in' where tournament_id = ${id} and user_id = ${b}`;
    const at = (min: number) => new Date(start.getTime() - min * 60_000);
    await sql`select public._checkin_mails(${at(45)})`;   // antes de abrir
    expect(await sql`select 1 from public.email_outbox where kind = 'checkin' and ref = ${id}`).toHaveLength(0);
    await sql`select public._checkin_mails(${at(29)})`;
    await sql`select public._checkin_mails(${at(20)})`;
    const rows = await sql`select user_id from public.email_outbox where kind = 'checkin' and ref = ${id}`;
    expect(rows.map((r) => r.user_id)).toEqual([a]);
  });
});

describe("aviso de ronda lista", () => {
  it("cuando confirma la última mesa, el staff recibe un aviso una sola vez por ronda", async () => {
    const org = (await sql`select id from public.profiles where username = 'bets'`)[0]!.id;
    const id = (await as(org, (tx) => tx`select public.create_tournament(${sql.json({
      name: "Copa Rondas", category: "casual", format: "swiss_topcut", swiss_rounds: 2, top_cut: 4,
      swiss_best_of: 1, top_best_of: 3, capacity: 4, starts_at: new Date(Date.now() + 10 * 60_000).toISOString(),
    })}) as id`))[0]!.id as string;
    await as(org, (tx) => tx`select public.publish_tournament(${id})`);
    for (let i = 0; i < 4; i++) {
      const p = await newUser(`ronda${i}`);
      await as(p, (tx) => tx`select public.register(${id})`);
      await as(p, (tx) => tx`select public.checkin(${id})`);
    }
    await startTournament(sql, id, org);
    const avisos = async () => (await sql`select title, body from public.notifications where user_id = ${org} and title like ${"%lista en Copa Rondas"} order by id`);

    // Confirma una mesa: todavía falta otra, sin aviso.
    const [m1] = await sql`select m.id, ra.user_id ua, rb.user_id ub from public.matches m join public.registrations ra on ra.id = m.a join public.registrations rb on rb.id = m.b where m.tournament_id = ${id} order by m.table_no limit 1`;
    await as(m1!.ua, (tx) => tx`select public.report_result(${m1!.id}, 1, 0, 0)`);
    await as(m1!.ub, (tx) => tx`select public.confirm_result(${m1!.id})`);
    expect(await avisos()).toHaveLength(0);

    await playRound(id, () => "a");
    let a = await avisos();
    expect(a.map((x) => x.title)).toEqual(["Ronda 1 lista en Copa Rondas"]);
    expect(a[0]!.body).toContain("la ronda 2");
    // El cron no lo repite.
    expect((await sql`select public._round_ready_notices() as n`)[0]!.n).toBe(0);

    await nextRound(sql, id, org);
    await playRound(id, () => "a");
    a = await avisos();
    expect(a.map((x) => x.title)).toEqual(["Ronda 1 lista en Copa Rondas", "Ronda 2 lista en Copa Rondas"]);
    expect(a[1]!.body).toContain("el top cut");
  });
});

describe("mazos permitidos y premios", () => {
  it("solo deja declarar mazos de la lista, sin importar acentos ni mayúsculas", async () => {
    const org = (await sql`select id from public.profiles where username = 'bets'`)[0]!.id;
    await expect(as(org, (tx) => tx`select public.create_tournament(${sql.json({
      name: "Copa Lista Mala", category: "casual", format: "swiss", swiss_rounds: 1, deck_policy: "fijo",
      restrictions: { allowedArchetypes: ["Charizard Entei", "charizard-entei"] }, starts_at: new Date(Date.now() + 30 * 3_600_000).toISOString(),
    })})`)).rejects.toThrow(/repetidos/);
    const id = (await as(org, (tx) => tx`select public.create_tournament(${sql.json({
      name: "Copa Meta", category: "casual", format: "swiss", swiss_rounds: 1, deck_policy: "fijo",
      restrictions: { allowedArchetypes: ["Charizard Entei", "Suicune Baxcalibur"] }, starts_at: new Date(Date.now() + 30 * 3_600_000).toISOString(),
    })}) as id`))[0]!.id as string;
    await as(org, (tx) => tx`select public.publish_tournament(${id})`);
    const p = await newUser("metaplayer");
    await as(p, (tx) => tx`select public.register(${id})`);
    await expect(as(p, (tx) => tx`select public.declare_deck(${id}, 0, 'Mewtwo ex', ${`${id}/${p}/x.jpg`})`)).rejects.toThrow(/lista de mazos permitidos/);
    await as(p, (tx) => tx`select public.declare_deck(${id}, 0, 'SUICUNE báxcalibur', ${`${id}/${p}/x.jpg`})`);
    expect((await sql`select count(*)::int n from public.deck_declarations where tournament_id = ${id}`)[0]!.n).toBe(1);
  });

  it("editar guarda premios; al terminar se crean entregas y siguen el flujo elegir → enviar → entregar → recibir", async () => {
    const org = (await sql`select id from public.profiles where username = 'bets'`)[0]!.id;
    const id = (await as(org, (tx) => tx`select public.create_tournament(${sql.json({
      name: "Copa Premios", category: "casual", format: "swiss", swiss_rounds: 1, capacity: 4,
      starts_at: new Date(Date.now() + 10 * 60_000).toISOString(),
    })}) as id`))[0]!.id as string;
    await as(org, (tx) => tx`select public.update_tournament(${id}, ${sql.json({ prize_hours: 24, prize_list: [
      { place: "1", kind: "dinero", detail: "$100 MXN" },
      { place: "1", kind: "carta", detail: "Carta ★★", choice: "libre" },
      { place: "2", kind: "carta", detail: "Carta ★★ de mi colección", choice: "lista", options: ["Opción A", "Opción B"] },
    ] })})`);
    const [cfg] = await sql`select prize_hours, jsonb_array_length(prize_list) n from public.tournaments where id = ${id}`;
    expect(cfg).toEqual({ prize_hours: 24, n: 3 });
    await as(org, (tx) => tx`select public.publish_tournament(${id})`);
    const ps: string[] = [];
    for (let i = 0; i < 4; i++) {
      const p = await newUser(`premio${i}`);
      ps.push(p);
      await as(p, (tx) => tx`select public.register(${id})`);
      await as(p, (tx) => tx`select public.checkin(${id})`);
    }
    await startTournament(sql, id, org);
    await playRound(id, () => "a");
    await nextRound(sql, id, org);
    expect((await sql`select status from public.tournaments where id = ${id}`)[0]!.status).toBe("finished");

    const awards = await sql`select a.*, r.placement from public.prize_awards a join public.results r on r.registration_id = a.registration_id where a.tournament_id = ${id} order by a.placement, a.prize_idx`;
    expect(awards.map((a) => [a.placement, a.choice_mode])).toEqual([[1, "none"], [1, "libre"], [2, "lista"]]);
    const first = awards[0]!.user_id as string, second = awards[2]!.user_id as string;
    expect((await sql`select count(*)::int n from public.notifications where user_id = ${first} and kind = 'premio'`)[0]!.n).toBe(1);
    expect((await sql`select count(*)::int n from public.notifications where user_id = ${org} and title = 'Premios por entregar en Copa Premios'`)[0]!.n).toBe(1);

    // Solo el ganador ve su entrega; el staff ve todas con ID de amigo.
    expect((await as(second, (tx) => tx`select id from public.prize_awards where tournament_id = ${id}`)).length).toBe(1);
    const staffRows = await as(org, (tx) => tx`select * from public.staff_prize_awards(${id})`);
    expect(staffRows.length).toBe(3);
    expect(staffRows[0]!.friend_id).toBe("4821093755126604");
    await expect(as(second, (tx) => tx`select * from public.staff_prize_awards(${id})`)).rejects.toThrow(/staff/);

    // Elegir: opción fuera de la lista no; el staff no elige antes de 24 h; nada de contacto en texto libre.
    await expect(as(second, (tx) => tx`select public.choose_prize(${awards[2]!.id}, 'Otra')`)).rejects.toThrow(/opciones/);
    await expect(as(org, (tx) => tx`select public.choose_prize(${awards[2]!.id}, 'Opción A')`)).rejects.toThrow(/24 horas/);
    await as(second, (tx) => tx`select public.choose_prize(${awards[2]!.id}, 'Opción B')`);
    await expect(as(second, (tx) => tx`select public.choose_prize(${awards[2]!.id}, 'Opción A')`)).rejects.toThrow(/Ya se eligió/);
    await expect(as(first, (tx) => tx`select public.choose_prize(${awards[1]!.id}, 'escríbeme a juan@correo.com')`)).rejects.toThrow(/correos/);
    await as(first, (tx) => tx`select public.choose_prize(${awards[1]!.id}, 'Mewtwo ex ★★')`);

    // Entregar: no se puede marcar entregado lo que no se ha elegido; el ganador confirma o abre caso.
    await expect(as(first, (tx) => tx`select public.prize_step(${awards[0]!.id}, 'entregado')`)).rejects.toThrow(/staff/);
    await as(org, (tx) => tx`select public.prize_step(${awards[1]!.id}, 'enviado')`);
    expect((await sql`select title from public.notifications where user_id = ${first} order by id desc limit 1`)[0]!.title).toBe("Acepta la solicitud de amistad en Pocket");
    await expect(as(first, (tx) => tx`select public.confirm_prize(${awards[1]!.id}, false)`)).rejects.toThrow(/plazo/);
    await as(org, (tx) => tx`select public.prize_step(${awards[1]!.id}, 'entregado')`);
    await as(first, (tx) => tx`select public.confirm_prize(${awards[1]!.id}, true)`);
    await as(org, (tx) => tx`select public.prize_step(${awards[2]!.id}, 'entregado')`);
    await as(second, (tx) => tx`select public.confirm_prize(${awards[2]!.id}, false)`);
    const [c] = await sql`select c.kind, c.status from public.prize_awards a join public.cases c on c.id = a.case_id where a.id = ${awards[2]!.id}`;
    expect(c).toEqual({ kind: "premio", status: "open" });

    // Plazo vencido: avisa una sola vez y deja avisar al ganador.
    expect((await sql`select public._prize_overdue(now() + interval '25 hours') n`)[0]!.n).toBe(1);
    expect((await sql`select public._prize_overdue(now() + interval '26 hours') n`)[0]!.n).toBe(0);
    await as(first, (tx) => tx`select public.confirm_prize(${awards[0]!.id}, false)`);
    expect((await sql`select count(*)::int n from public.cases where tournament_id = ${id} and kind = 'premio'`)[0]!.n).toBe(2);
  });
});

describe("flujo de ronda", () => {
  it("avisa al ausente, no duplica casos, deja reclamar la victoria y avanza sola un minuto después", async () => {
    const org = (await sql`select id from public.profiles where username = 'bets'`)[0]!.id;
    const id = (await as(org, (tx) => tx`select public.create_tournament(${sql.json({
      name: "Copa Flujo", category: "casual", format: "swiss", swiss_rounds: 2, capacity: 4, noshow_minutes: 10,
      starts_at: new Date(Date.now() + 10 * 60_000).toISOString(),
    })}) as id`))[0]!.id as string;
    expect((await sql`select auto_advance, noshow_minutes from public.tournaments where id = ${id}`)[0]).toEqual({ auto_advance: true, noshow_minutes: 10 });
    await as(org, (tx) => tx`select public.publish_tournament(${id})`);
    for (let i = 0; i < 4; i++) {
      const p = await newUser(`flujo${i}`);
      await as(p, (tx) => tx`select public.register(${id})`);
      await as(p, (tx) => tx`select public.checkin(${id})`);
    }
    await startTournament(sql, id, org);
    const ms = await sql`select m.id, ra.user_id ua, rb.user_id ub from public.matches m join public.registrations ra on ra.id = m.a join public.registrations rb on rb.id = m.b where m.tournament_id = ${id} order by m.table_no`;
    const [m1, m2] = [ms[0]!, ms[1]!];
    // Mesa 1: solo llega A.
    await as(m1.ua, (tx) => tx`select public.table_checkin(${m1.id})`);
    await as(m2.ua, (tx) => tx`select public.table_checkin(${m2.id})`);
    await as(m2.ub, (tx) => tx`select public.table_checkin(${m2.id})`);

    // Avisos a los 3 y 7 minutos, solo al que falta y una vez cada uno.
    const nudge = async (min: number) => {
      await sql`select public._absent_nudges(now() + make_interval(mins => ${min}))`;
      return (await sql`select m.nudges, (select count(*)::int from public.notifications where user_id = ${m1.ub} and kind = 'ronda' and title like 'Tu rival%') sent
                        from public.matches m where m.id = ${m1.id}`)[0];
    };
    expect(await nudge(2)).toEqual({ nudges: 0, sent: 0 });
    expect(await nudge(3)).toEqual({ nudges: 1, sent: 1 });
    expect(await nudge(4)).toEqual({ nudges: 1, sent: 1 });
    expect(await nudge(7)).toEqual({ nudges: 2, sent: 2 });
    expect(await nudge(9)).toEqual({ nudges: 2, sent: 2 });
    // La mesa 2 tiene a los dos: nadie recibe aviso.
    expect((await sql`select nudges from public.matches where id = ${m2.id}`)[0]!.nudges).toBe(0);
    const titles = (await sql`select title, body from public.notifications where user_id = ${m1.ub} and kind = 'ronda' order by id`).map((r) => r.title);
    expect(titles.filter((x) => x === "Tu rival te espera en la mesa 1")).toHaveLength(2);

    // Llamar al juez por ausencia: un solo caso y aviso al ausente.
    const c1 = (await as(m1.ua, (tx) => tx`select public.call_judge(${m1.id}, 'ausente') as c`))[0]!.c;
    const c2 = (await as(m1.ua, (tx) => tx`select public.call_judge(${m1.id}, 'ausente') as c`))[0]!.c;
    expect(c2).toBe(c1);
    expect((await sql`select count(*)::int n from public.notifications where user_id = ${m1.ub} and title like 'Llamaron al juez%'`)[0]!.n).toBe(1);

    // Reclamar: antes de tiempo no; el ausente no puede; pasado el tiempo sí.
    await expect(as(m1.ua, (tx) => tx`select public.claim_no_show(${m1.id})`)).rejects.toThrow(/Todavía no/);
    await expect(as(m1.ub, (tx) => tx`select public.claim_no_show(${m1.id})`)).rejects.toThrow(/Estoy en la mesa/);
    await sql`update public.rounds set started_at = now() - interval '11 minutes' where tournament_id = ${id}`;
    await as(m1.ua, (tx) => tx`select public.claim_no_show(${m1.id})`);
    const [r1] = await sql`select m.status, m.confirmed_how, m.games_a, g.status as absent from public.matches m join public.registrations g on g.id = m.b where m.id = ${m1.id}`;
    expect(r1).toEqual({ status: "confirmed", confirmed_how: "ausencia", games_a: 1, absent: "dropped" });
    expect((await sql`select count(*)::int n from public.cases where id = ${c1} and status = 'resolved'`)[0]!.n).toBe(1);

    // Mesa 2 confirma: un solo aviso de ronda lista; avanza sola pasado un minuto, no antes; el freno del staff la detiene.
    await as(m2.ua, (tx) => tx`select public.report_result(${m2.id}, 1, 0, 0)`);
    await as(m2.ub, (tx) => tx`select public.confirm_result(${m2.id})`);
    expect((await sql`select count(*)::int n from public.notifications where user_id = ${org} and title = 'Ronda 1 lista en Copa Flujo'`)[0]!.n).toBe(1);
    expect((await sql`select count(*)::int n from public._auto_advance_due(now())`)[0]!.n).toBe(0);
    await as(org, (tx) => tx`select public.set_round_hold(${id}, true)`);
    await tick(sql, Date.now() + 61_000);
    expect((await sql`select current_round from public.tournaments where id = ${id}`)[0]!.current_round).toBe(1);
    await as(org, (tx) => tx`select public.set_round_hold(${id}, false)`);
    await tick(sql, Date.now() + 61_000);
    expect((await sql`select current_round from public.tournaments where id = ${id}`)[0]!.current_round).toBe(2);
    const body = (await sql`select body from public.notifications where user_id = ${m2.ua} and title like 'Ronda 2: Mesa%' order by id desc limit 1`)[0]!.body;
    expect(body).toContain("Una sola partida");
  });

  it("con avance manual o casos abiertos, espera al staff", async () => {
    const org = (await sql`select id from public.profiles where username = 'bets'`)[0]!.id;
    const id = (await as(org, (tx) => tx`select public.create_tournament(${sql.json({
      name: "Copa Manual", category: "casual", format: "swiss", swiss_rounds: 2, capacity: 2, auto_advance: false, noshow_minutes: null,
      starts_at: new Date(Date.now() + 10 * 60_000).toISOString(),
    })}) as id`))[0]!.id as string;
    await as(org, (tx) => tx`select public.publish_tournament(${id})`);
    for (let i = 0; i < 2; i++) {
      const p = await newUser(`manual${i}`);
      await as(p, (tx) => tx`select public.register(${id})`);
      await as(p, (tx) => tx`select public.checkin(${id})`);
    }
    await startTournament(sql, id, org);
    const [m] = await sql`select m.id, ra.user_id ua from public.matches m join public.registrations ra on ra.id = m.a where m.tournament_id = ${id}`;
    await as(m!.ua, (tx) => tx`select public.table_checkin(${m!.id})`);
    await sql`update public.rounds set started_at = now() - interval '30 minutes' where tournament_id = ${id}`;
    await expect(as(m!.ua, (tx) => tx`select public.claim_no_show(${m!.id})`)).rejects.toThrow(/decide el juez/);
    await playRound(id, () => "a");
    expect((await sql`select body from public.notifications where user_id = ${org} and title = 'Ronda 1 lista en Copa Manual'`)[0]!.body).toContain("desde el Panel");
    await tick(sql, Date.now() + 120_000);
    expect((await sql`select current_round from public.tournaments where id = ${id}`)[0]!.current_round).toBe(1);
  });
});

describe("ajustes de la auditoría", () => {
  it("con inscripción abierta se ajustan rondas y top (avisando a inscritos), pero no partidas ni tipo", async () => {
    const org = (await sql`select id from public.profiles where username = 'bets'`)[0]!.id;
    const id = (await as(org, (tx) => tx`select public.create_tournament(${sql.json({
      name: "Copa Ajuste", category: "casual", format: "swiss_topcut", swiss_rounds: 4, top_cut: 4, swiss_best_of: 1, top_best_of: 3,
      starts_at: new Date(Date.now() + 30 * 3_600_000).toISOString(),
    })}) as id`))[0]!.id as string;
    await as(org, (tx) => tx`select public.publish_tournament(${id})`);
    const p = await newUser("ajuste1");
    await as(p, (tx) => tx`select public.register(${id})`);
    await as(org, (tx) => tx`select public.update_tournament(${id}, ${sql.json({ swiss_rounds: 3, top_cut: 2 })})`);
    expect((await sql`select swiss_rounds, top_cut from public.tournaments where id = ${id}`)[0]).toEqual({ swiss_rounds: 3, top_cut: 2 });
    expect((await sql`select body from public.notifications where user_id = ${p} and title = 'Cambió el formato de Copa Ajuste'`)[0]!.body).toContain("3 rondas suizas y top 2");
    await expect(as(org, (tx) => tx`select public.update_tournament(${id}, ${sql.json({ swiss_best_of: 3 })})`)).rejects.toThrow(/partidas/);
    await expect(as(org, (tx) => tx`select public.update_tournament(${id}, ${sql.json({ format: "swiss" })})`)).rejects.toThrow(/tipo de torneo/);
    // Cambiar solo la fecha no avisa de cambio de formato.
    await as(org, (tx) => tx`select public.update_tournament(${id}, ${sql.json({ capacity: 20 })})`);
    expect((await sql`select count(*)::int n from public.notifications where user_id = ${p} and title = 'Cambió el formato de Copa Ajuste'`)[0]!.n).toBe(1);
  });

  it("la pausa no cuenta para la victoria por ausencia", async () => {
    const org = (await sql`select id from public.profiles where username = 'bets'`)[0]!.id;
    const id = (await as(org, (tx) => tx`select public.create_tournament(${sql.json({
      name: "Copa Pausa", category: "casual", format: "swiss", swiss_rounds: 1, capacity: 2, noshow_minutes: 10,
      starts_at: new Date(Date.now() + 10 * 60_000).toISOString(),
    })}) as id`))[0]!.id as string;
    await as(org, (tx) => tx`select public.publish_tournament(${id})`);
    for (let i = 0; i < 2; i++) {
      const u = await newUser(`pausa${i}`);
      await as(u, (tx) => tx`select public.register(${id})`);
      await as(u, (tx) => tx`select public.checkin(${id})`);
    }
    await startTournament(sql, id, org);
    const [m] = await sql`select m.id, m.round_id, ra.user_id ua from public.matches m join public.registrations ra on ra.id = m.a where m.tournament_id = ${id}`;
    await as(m!.ua, (tx) => tx`select public.table_checkin(${m!.id})`);
    // Pausa y reanuda: queda registrado el tiempo en pausa.
    await as(org, (tx) => tx`select public.staff_round_clock(${m!.round_id}, 'pausar')`);
    await sql`update public.rounds set paused_at = now() - interval '5 minutes' where id = ${m!.round_id}`;
    await as(org, (tx) => tx`select public.staff_round_clock(${m!.round_id}, 'reanudar')`);
    const [r] = await sql`select extract(epoch from paused_total)::int s, paused_at from public.rounds where id = ${m!.round_id}`;
    expect(r!.s).toBeGreaterThanOrEqual(299);
    expect(r!.paused_at).toBeNull();
    // 12 minutos desde el inicio con 5 en pausa: todavía no.
    await sql`update public.rounds set started_at = now() - interval '12 minutes' where id = ${m!.round_id}`;
    await expect(as(m!.ua, (tx) => tx`select public.claim_no_show(${m!.id})`)).rejects.toThrow(/Todavía no/);
    await sql`update public.rounds set started_at = now() - interval '16 minutes' where id = ${m!.round_id}`;
    await as(m!.ua, (tx) => tx`select public.claim_no_show(${m!.id})`);
    expect((await sql`select confirmed_how from public.matches where id = ${m!.id}`)[0]!.confirmed_how).toBe("ausencia");
  });
});

describe("ajustes de Interprimates", () => {
  const soon = (h: number) => new Date(Date.now() + h * 3_600_000).toISOString();
  const shortly = new Date(Date.now() + 10 * 60_000).toISOString();
  const orgId = async () => (await sql`select id from public.profiles where username = 'bets'`)[0]!.id as string;
  async function fill(id: string, prefix: string, n: number): Promise<string[]> {
    const out: string[] = [];
    for (let i = 0; i < n; i++) {
      const p = await newUser(`${prefix}${i}`);
      await as(p, (tx) => tx`select public.register(${id})`);
      await as(p, (tx) => tx`select public.checkin(${id})`);
      out.push(p);
    }
    return out;
  }

  it("con lista de mazos se elige con un botón: sin captura, aprobado y sin aviso al staff", async () => {
    const org = await orgId();
    const id = (await as(org, (tx) => tx`select public.create_tournament(${sql.json({
      name: "Copa Botón", category: "casual", format: "swiss", swiss_rounds: 2, deck_policy: "por_ronda",
      restrictions: { allowedArchetypes: ["Charizard Entei", "M Lucario", "Dedenne Indeedee"] }, starts_at: soon(30),
    })}) as id`))[0]!.id as string;
    await as(org, (tx) => tx`select public.publish_tournament(${id})`);
    const p = await newUser("boton1");
    await as(p, (tx) => tx`select public.register(${id})`);
    await as(p, (tx) => tx`select public.declare_deck(${id}, 1, 'm lucario', null)`);
    await as(p, (tx) => tx`select public.declare_deck(${id}, 1, 'Dedenne Indeedee', null)`);
    const [d] = await sql`select archetype, screenshot, status from public.deck_declarations where tournament_id = ${id}`;
    expect(d).toEqual({ archetype: "Dedenne Indeedee", screenshot: null, status: "approved" });
    expect((await sql`select count(*)::int n from public.notifications where user_id = ${org} and title like '%por revisar en Copa Botón'`)[0]!.n).toBe(0);
    await expect(as(p, (tx) => tx`select public.declare_deck(${id}, 2, 'Mewtwo ex', null)`)).rejects.toThrow(/lista de mazos permitidos/);
  });

  it("sin lista los mazos se revisan, y el staff recibe un solo aviso con el conteo", async () => {
    const org = await orgId();
    const id = (await as(org, (tx) => tx`select public.create_tournament(${sql.json({
      name: "Copa Conteo", category: "casual", format: "swiss", swiss_rounds: 1, deck_policy: "fijo", starts_at: soon(30),
    })}) as id`))[0]!.id as string;
    await as(org, (tx) => tx`select public.publish_tournament(${id})`);
    const ps = [await newUser("conteo1"), await newUser("conteo2"), await newUser("conteo3")];
    for (const p of ps) {
      await as(p, (tx) => tx`select public.register(${id})`);
      await expect(as(p, (tx) => tx`select public.declare_deck(${id}, 0, 'Control', null)`)).rejects.toThrow(/captura/);
      await as(p, (tx) => tx`select public.declare_deck(${id}, 0, 'Control', ${`${id}/${p}/x.jpg`})`);
    }
    const avisos = await sql`select title, body, read_at from public.notifications where user_id = ${org} and title like '%por revisar en Copa Conteo'`;
    expect(avisos).toHaveLength(1);
    expect(avisos[0]!.title).toBe("3 mazos por revisar en Copa Conteo");
    expect(avisos[0]!.body).toBe("Último: conteo3 subió Control.");
    for (const d of await sql`select id from public.deck_declarations where tournament_id = ${id}`) {
      await as(org, (tx) => tx`select public.review_deck(${d.id}, true)`);
    }
    expect((await sql`select read_at from public.notifications where user_id = ${org} and title like '%por revisar en Copa Conteo'`)[0]!.read_at).not.toBeNull();
  });

  it("jornadas: el top cut va a la última jornada y se marcan huecos, repetidas y fechas fuera de orden", async () => {
    const org = await orgId();
    const base = { name: "Copa Jornadas", category: "casual", format: "swiss_topcut", swiss_rounds: 2, top_cut: 4, starts_at: soon(30) };
    const s = (h: number, rounds: number[]) => ({ startsAt: soon(h), rounds });
    const id = (await as(org, (tx) => tx`select public.create_tournament(${sql.json({ ...base, pace: { kind: "jornadas", sessions: [s(30, [1]), s(54, [2])] } })}) as id`))[0]!.id;
    const [t] = await sql`select pace from public.tournaments where id = ${id}`;
    expect(t!.pace.sessions.map((x: { rounds: number[] }) => x.rounds)).toEqual([[1], [2, 3, 4]]);
    const bad = (sessions: unknown[]) => as(org, (tx) => tx`select public.create_tournament(${sql.json({ ...base, pace: { kind: "jornadas", sessions } })})`);
    await expect(bad([s(30, [1]), s(54, [3])])).rejects.toThrow(/ronda 2 no está/);
    await expect(bad([s(30, [1, 2]), s(54, [2])])).rejects.toThrow(/dos jornadas/);
    await expect(bad([s(54, [1]), s(30, [2])])).rejects.toThrow(/orden de fecha/);
  });

  it("por jornadas no salta a la otra fecha, pero después de la final el torneo se cierra solo", async () => {
    const org = await orgId();
    const past = (m: number) => new Date(Date.now() - m * 60_000).toISOString();
    const id = (await as(org, (tx) => tx`select public.create_tournament(${sql.json({
      name: "Copa Cierre", category: "casual", format: "swiss", swiss_rounds: 2, capacity: 4, starts_at: shortly,
      pace: { kind: "jornadas", sessions: [{ startsAt: past(20), rounds: [1] }, { startsAt: past(10), rounds: [2] }] },
    })}) as id`))[0]!.id as string;
    await as(org, (tx) => tx`select public.publish_tournament(${id})`);
    await fill(id, "cierre", 4);
    await startTournament(sql, id, org);
    await playRound(id, () => "a");
    await tick(sql, Date.now() + 61_000);
    expect((await sql`select current_round from public.tournaments where id = ${id}`)[0]!.current_round).toBe(1);
    await nextRound(sql, id, org);
    await playRound(id, () => "a");
    expect((await sql`select body from public.notifications where user_id = ${org} and title = 'Ronda 2 lista en Copa Cierre'`)[0]!.body).toContain("se cierra solo");
    await tick(sql, Date.now() + 61_000);
    expect((await sql`select status from public.tournaments where id = ${id}`)[0]!.status).toBe("finished");
  });

  it("grupos y play offs: todos contra todos en su grupo, cruces sin repetir grupo y cierre", async () => {
    const org = await orgId();
    await expect(as(org, (tx) => tx`select public.create_tournament(${sql.json({
      name: "Copa Grupos Chica", category: "casual", format: "groups", group_count: 4, group_advance: 2, capacity: 8, starts_at: shortly,
    })})`)).rejects.toThrow(/al menos 12/);
    const id = (await as(org, (tx) => tx`select public.create_tournament(${sql.json({
      name: "Copa Grupos", category: "casual", format: "groups", group_count: 3, group_advance: 2, capacity: 12, starts_at: shortly,
    })}) as id`))[0]!.id as string;
    await as(org, (tx) => tx`select public.publish_tournament(${id})`);
    const ps = await fill(id, "grupo", 10);
    await startTournament(sql, id, org);
    const regs = await sql`select id, user_id, group_no from public.registrations where tournament_id = ${id}`;
    const group = new Map(regs.map((r) => [r.id, r.group_no]));
    expect(regs.every((r) => r.group_no !== null)).toBe(true);
    expect([...new Set(regs.map((r) => r.group_no))].sort()).toEqual([0, 1, 2]);
    const [t1] = await sql`select swiss_rounds, stage from public.tournaments where id = ${id}`;
    expect(t1).toEqual({ swiss_rounds: 3, stage: "swiss" });
    const strength = (u: string) => ps.indexOf(u);
    let guard = 0;
    while ((await sql`select status from public.tournaments where id = ${id}`)[0]!.status === "running" && guard++ < 10) {
      await playRound(id, (a, b) => (strength(a) < strength(b) ? "a" : "b"));
      await nextRound(sql, id, org);
    }
    expect((await sql`select status from public.tournaments where id = ${id}`)[0]!.status).toBe("finished");
    const ms = await sql`select m.a, m.b, r.stage, r.number from public.matches m join public.rounds r on r.id = m.round_id where m.tournament_id = ${id} and m.b is not null`;
    const groupMs = ms.filter((m) => m.stage === "swiss");
    expect(groupMs.every((m) => group.get(m.a) === group.get(m.b))).toBe(true);
    const pairs = groupMs.map((m) => [m.a, m.b].sort().join("|"));
    expect(new Set(pairs).size).toBe(pairs.length);
    expect(pairs).toHaveLength(3 + 3 + 6); // grupos de 3, 3 y 4
    const firstTop = Math.min(...ms.filter((m) => m.stage === "top").map((m) => m.number));
    expect(ms.filter((m) => m.number === firstTop).every((m) => group.get(m.a) !== group.get(m.b))).toBe(true);
    const res = await sql`select placement from public.results where tournament_id = ${id} order by placement`;
    expect(res.map((r) => r.placement)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect((await sql`select count(*)::int n from public.notifications where title like 'Ronda%' and body like '%Play offs:%'`)[0]!.n).toBeGreaterThan(0);
  });
});

describe("fotos de premios", () => {
  it("acepta hasta 3 fotos con ruta válida y rechaza rutas raras", async () => {
    const org = (await sql`select id from public.profiles where username = 'bets'`)[0]!.id as string;
    const u = "11111111-2222-3333-4444-555555555555";
    const base = { name: "Copa Fotos", category: "casual", format: "swiss", swiss_rounds: 1, starts_at: new Date(Date.now() + 86_400_000).toISOString() };
    const prize = (images: string[]) => [{ place: "1", kind: "carta", detail: "Una carta a elegir", choice: "lista", options: ["Uno", "Dos"], images }];
    const id = (await as(org, (tx) => tx`select public.create_tournament(${sql.json({ ...base, prize_list: prize([`${u}/${u}.jpg`, `${u}/${u}.png`]) })}) as id`))[0]!.id;
    const [t] = await sql`select prize_list from public.tournaments where id = ${id}`;
    expect(t!.prize_list[0].images).toHaveLength(2);
    await expect(as(org, (tx) => tx`select public.create_tournament(${sql.json({ ...base, prize_list: prize(["../otro/archivo.jpg"]) })})`)).rejects.toThrow(/foto de premio no es válida/);
    await expect(as(org, (tx) => tx`select public.create_tournament(${sql.json({ ...base, prize_list: prize([1, 2, 3, 4].map(() => `${u}/${u}.jpg`)) })})`)).rejects.toThrow(/hasta 3 fotos/);
  });
});

describe("fotos en la entrega de premios", () => {
  it("valida las rutas y el máximo de 3", async () => {
    const u = "11111111-2222-3333-4444-555555555555";
    await expect(sql`select public._check_prize_images(${[`${u}/${u}.jpg`]}::text[])`).resolves.toBeDefined();
    await expect(sql`select public._check_prize_images(${["../x.jpg"]}::text[])`).rejects.toThrow(/no es válida/);
    await expect(sql`select public._check_prize_images(${[1, 2, 3, 4].map(() => `${u}/${u}.png`)}::text[])`).rejects.toThrow(/hasta 3 fotos/);
    const [c] = await sql`select count(*)::int as n from information_schema.columns where table_name = 'prize_awards' and column_name = 'images'`;
    expect(c!.n).toBe(1);
  });
});

describe("invita amigos", () => {
  it("código, amigos activos al terminar un torneo, insignias e inscripción prioritaria", async () => {
    const host = await newUser("anfitrion");
    const org2 = await newUser("org_dos");
    await sql`insert into public.platform_roles (user_id, role) values (${host}, 'organizer'), (${org2}, 'organizer')`;
    const a = await newUser("amiga_a");
    const b = await newUser("amigo_b");
    const c = await newUser("sin_codigo");

    const [{ code }] = await as(host, (tx) => tx`select public.my_invite_code() as code`) as [{ code: string }];
    expect(code).toMatch(/^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{6}$/);
    // El mismo código cada vez.
    expect((await as(host, (tx) => tx`select public.my_invite_code() as code`))[0]!.code).toBe(code);

    // Se acepta en minúsculas y con guion.
    const typed = `${code.slice(0, 3).toLowerCase()}-${code.slice(3).toLowerCase()}`;
    expect((await as(a, (tx) => tx`select public.claim_referral(${typed}) as who`))[0]!.who).toBe("anfitrion");
    await expect(as(a, (tx) => tx`select public.claim_referral(${code})`)).rejects.toThrow(/Ya tienes/);
    await expect(as(host, (tx) => tx`select public.claim_referral(${code})`)).rejects.toThrow(/propio código/);
    await expect(as(c, (tx) => tx`select public.claim_referral('XXXXX0')`)).rejects.toThrow(/no es válido/);
    await expect(as(c, (tx) => tx`select public.claim_referral('ZZZZZZ')`)).rejects.toThrow(/No encontramos/);
    await as(b, (tx) => tx`select public.claim_referral(${code})`);
    // Sin invitarse en círculo.
    const [{ code: codeA }] = await as(a, (tx) => tx`select public.my_invite_code() as code`) as [{ code: string }];
    await expect(as(host, (tx) => tx`select public.claim_referral(${codeA})`)).rejects.toThrow(/el uno al otro/);
    // El que invita recibe aviso al unirse cada amigo.
    expect((await sql`select count(*)::int n from public.notifications where user_id = ${host} and title like '%se unió con tu invitación'`)[0]!.n).toBe(2);

    // Registrarse no basta: todavía 0 activos.
    let mine = (await as(host, (tx) => tx`select public.my_referrals() as r`))[0]!.r;
    expect(mine).toMatchObject({ code, active: 0, badges: [] });
    expect(mine.friends).toHaveLength(2);

    // Juegan y terminan un torneo.
    const t1 = (await as(host, (tx) => tx`select public.create_tournament(${sql.json({
      name: "Copa de Amigos", category: "casual", format: "swiss", swiss_rounds: 1, starts_at: new Date(Date.now() + 5 * 60_000).toISOString(),
    })}) as id`))[0]!.id;
    await as(host, (tx) => tx`select public.publish_tournament(${t1})`);
    for (const p of [a, b]) {
      await as(p, (tx) => tx`select public.register(${t1})`);
      await as(p, (tx) => tx`select public.checkin(${t1})`);
    }
    await startTournament(sql, t1, host);
    await playRound(t1, () => "a");
    await nextRound(sql, t1, host);
    expect((await sql`select status from public.tournaments where id = ${t1}`)[0]!.status).toBe("finished");

    mine = (await as(host, (tx) => tx`select public.my_referrals() as r`))[0]!.r;
    expect(mine.active).toBe(2);
    expect(mine.badges).toEqual(["reclutador1"]);
    // Pionero quedó cerrada en Reta Zero: ya no se gana.
    expect((await sql`select badge from public.badges where user_id = ${a}`).map((x) => x.badge)).toEqual([]);
    expect((await sql`select count(*)::int n from public.notifications where user_id = ${host} and title like '%terminó su primer torneo'`)[0]!.n).toBe(2);
    // Ya jugó: no puede cambiar quién lo invitó ni poner código después.
    expect((await as(a, (tx) => tx`select public.my_referrals() as r`))[0]!.r).toMatchObject({ invited_by: "anfitrion", can_claim: false });
    expect((await as(host, (tx) => tx`select * from public.recruiter_ranking(now() - interval '1 day', now() + interval '1 day')`))).toEqual([{ username: "anfitrion", active: 2 }]);

    // Inscripción prioritaria de 24 h: solo con 2 amigos activos (o staff).
    const t2 = (await as(org2, (tx) => tx`select public.create_tournament(${sql.json({
      name: "Copa Prioritaria", category: "casual", format: "swiss", swiss_rounds: 1, priority_hours: 24,
      starts_at: new Date(Date.now() + 3 * 86_400_000).toISOString(),
    })}) as id`))[0]!.id;
    await as(org2, (tx) => tx`select public.publish_tournament(${t2})`);
    const [t2row] = await sql`select priority_hours, registration_opened_at from public.tournaments where id = ${t2}`;
    expect(t2row!.priority_hours).toBe(24);
    expect(t2row!.registration_opened_at).not.toBeNull();
    await expect(as(c, (tx) => tx`select public.register(${t2})`)).rejects.toThrow(/prioritaria/);
    await as(host, (tx) => tx`select public.register(${t2})`);
    // Pasadas las 24 h abre para todos.
    await sql`update public.tournaments set registration_opened_at = now() - interval '25 hours' where id = ${t2}`;
    await as(c, (tx) => tx`select public.register(${t2})`);
    // Fuera de 0, 24 o 48 no se acepta.
    await expect(as(org2, (tx) => tx`select public.create_tournament(${sql.json({ name: "Copa Mala", category: "casual", format: "swiss", swiss_rounds: 1, priority_hours: 12 })})`)).rejects.toThrow();
  });
});

describe("ventana de recompensas", () => {
  it("muestra una vez el resultado, las medallas y la insignia, y siempre avisa", async () => {
    const org = await newUser("org_premia");
    await sql`insert into public.platform_roles (user_id, role) values (${org}, 'organizer')`;
    const x = await newUser("jugador_x");
    const y = await newUser("jugador_y");
    expect((await as(x, (tx) => tx`select public.my_unseen_rewards() as r`))[0]!.r).toBeNull();
    const t = (await as(org, (tx) => tx`select public.create_tournament(${sql.json({
      name: "Copa Ventana", category: "casual", format: "swiss", swiss_rounds: 1, event_badge: { name: "Copa Ventana", subtitle: "Prueba · dic 2026", design: "cumbre" }, starts_at: new Date(Date.now() + 5 * 60_000).toISOString(),
    })}) as id`))[0]!.id;
    await as(org, (tx) => tx`select public.publish_tournament(${t})`);
    for (const p of [x, y]) {
      await as(p, (tx) => tx`select public.register(${t})`);
      await as(p, (tx) => tx`select public.checkin(${t})`);
    }
    await startTournament(sql, t, org);
    await playRound(t, () => "a");
    await nextRound(sql, t, org);

    const r = (await as(x, (tx) => tx`select public.my_unseen_rewards() as r`))[0]!.r;
    expect(r.result).toMatchObject({ tournament_id: t, name: "Copa Ventana", players: 2 });
    // Medalla especial: una por jugador que terminó, numerada por lugar final, con listón y constelación.
    expect(r.medals).toHaveLength(1);
    expect(r.medals[0]).toMatchObject({ name: "Copa Ventana", subtitle: "Prueba · dic 2026", total: 2, tournament_id: t });
    expect(r.medals[0].spec).toMatchObject({ base: "estrelladoble", gems: "constelacion", ribbon: ["lima", "cian"], holoTop: true });
    // Editar guarda la insignia y la prioridad.
    const t3 = (await as(org, (tx) => tx`select public.create_tournament(${sql.json({ name: "Copa Edita", category: "casual", format: "swiss", swiss_rounds: 1 })}) as id`))[0]!.id;
    await as(org, (tx) => tx`select public.update_tournament(${t3}, ${sql.json({ priority_hours: 24, event_badge: { name: "Copa Edita", premium_top: 2 } })})`);
    const [t3row] = await sql`select priority_hours, event_badge from public.tournaments where id = ${t3}`;
    expect(t3row).toMatchObject({ priority_hours: 24, event_badge: { name: "Copa Edita", premium_top: 2 } });
    await sql`delete from public.tournaments where id = ${t3}`;
    const eds = await sql`select m.edition, m.tier, x.placement from public.medals m join public.results x on x.user_id = m.user_id and x.tournament_id = m.tournament_id where m.tournament_id = ${t} order by m.edition`;
    expect(eds.map((e) => [e.edition, e.placement, e.tier])).toEqual([[1, 1, "campeon"], [2, 2, "top"]]);
    // Nombre de insignia con groserías o muy largo: no se acepta.
    await expect(as(org, (tx) => tx`select public.create_tournament(${sql.json({ name: "Copa Mala", category: "casual", format: "swiss", swiss_rounds: 1, event_badge: { name: "x".repeat(30), design: "fundador" } })})`)).rejects.toThrow(/3 a 22/);
    await as(x, (tx) => tx`select public.mark_rewards_seen()`);
    expect((await as(x, (tx) => tx`select public.my_unseen_rewards() as r`))[0]!.r).toBeNull();
    // Cerrar la ventana de uno no la cierra para el otro.
    expect((await as(y, (tx) => tx`select public.my_unseen_rewards() as r`))[0]!.r).not.toBeNull();
  });
});

describe("recordatorio para empezar", () => {
  it("avisa al staff 15 min antes, a la hora y si sigue sin empezar a los 30 min", async () => {
    const org = await newUser("org_reloj");
    await sql`insert into public.platform_roles (user_id, role) values (${org}, 'organizer')`;
    const t = (await as(org, (tx) => tx`select public.create_tournament(${sql.json({
      name: "Copa Reloj", category: "casual", format: "swiss", swiss_rounds: 1, pace: { kind: "en_vivo" },
      starts_at: new Date(Date.now() + 10 * 60_000).toISOString(),
    })}) as id`))[0]!.id;
    const count = async (title: string) => (await sql`select count(*)::int n from public.notifications where user_id = ${org} and title like ${title}`)[0]!.n;
    // En borrador no avisa.
    await sql`select public._start_reminders()`;
    expect(await count("%Copa Reloj%")).toBe(0);
    await as(org, (tx) => tx`select public.publish_tournament(${t})`);
    await sql`select public._start_reminders()`;
    await sql`select public._start_reminders()`;
    expect(await count("En 15 minutos empieza Copa Reloj")).toBe(1);
    // Llegó la hora (cambiar la hora reinicia los avisos).
    await sql`update public.tournaments set starts_at = now() - interval '1 minute' where id = ${t}`;
    await sql`select public._start_reminders()`;
    await sql`select public._start_reminders()`;
    expect(await count("Es hora de empezar Copa Reloj")).toBe(1);
    // Media hora tarde.
    await sql`update public.tournaments set starts_at = now() - interval '31 minutes', start_reminded_at = now(), start_soon_at = now() where id = ${t}`;
    await sql`select public._start_reminders()`;
    await sql`select public._start_reminders()`;
    expect(await count("Copa Reloj sigue sin empezar")).toBe(1);
    expect(await count("Es hora de empezar Copa Reloj")).toBe(1);
  });

  it("por ventana empieza solo: no pide tocar Empezar y solo avisa si no pudo empezar", async () => {
    const org = await newUser("org_ventana_sola");
    await sql`insert into public.platform_roles (user_id, role) values (${org}, 'organizer')`;
    const t = (await as(org, (tx) => tx`select public.create_tournament(${sql.json({
      name: "Copa Sola", category: "casual", format: "swiss", swiss_rounds: 1, pace: { kind: "ventana", windowHours: 24 },
      starts_at: new Date(Date.now() + 10 * 60_000).toISOString(),
    })}) as id`))[0]!.id;
    const count = async (title: string) => (await sql`select count(*)::int n from public.notifications where user_id = ${org} and title like ${title}`)[0]!.n;
    await as(org, (tx) => tx`select public.publish_tournament(${t})`);
    await sql`select public._start_reminders()`;
    await sql`update public.tournaments set starts_at = now() - interval '1 minute' where id = ${t}`;
    await sql`select public._start_reminders()`;
    expect(await count("%Copa Sola%")).toBe(0);
    await sql`update public.tournaments set starts_at = now() - interval '6 minutes' where id = ${t}`;
    await sql`select public._start_reminders()`;
    await sql`select public._start_reminders()`;
    expect(await count("Copa Sola no pudo empezar solo")).toBe(1);
  });
});

describe("avisar a todos", () => {
  it("solo superadmin, una vez por torneo, sin inscritos ni staff y respetando la baja de correos", async () => {
    const admin = await newUser("jefa_aviso");
    await sql`insert into public.platform_roles (user_id, role) values (${admin}, 'superadmin'), (${admin}, 'organizer')`;
    const inscrito = await newUser("ya_inscrito");
    const sinCorreo = await newUser("sin_correo");
    await sql`update public.profile_private set notify = coalesce(notify, '{}'::jsonb) || '{"correos": false}' where user_id = ${sinCorreo}`;
    const otro = await newUser("cualquiera");
    const t = (await as(admin, (tx) => tx`select public.create_tournament(${sql.json({
      name: "Copa Anuncio", category: "casual", format: "swiss", swiss_rounds: 1, starts_at: new Date(Date.now() + 3 * 86_400_000).toISOString(),
    })}) as id`))[0]!.id;
    await expect(as(admin, (tx) => tx`select public.broadcast_tournament(${t})`)).rejects.toThrow(/inscripción abierta/);
    await as(admin, (tx) => tx`select public.publish_tournament(${t})`);
    await as(inscrito, (tx) => tx`select public.register(${t})`);
    await expect(as(otro, (tx) => tx`select public.broadcast_tournament(${t})`)).rejects.toThrow(/superadmin/);

    const pre = (await as(admin, (tx) => tx`select public.broadcast_preview(${t}) as p`))[0]!.p;
    expect(pre.sent_at).toBeNull();
    expect(pre.notify).toBeGreaterThan(pre.email); // quien se dio de baja recibe aviso pero no correo
    const r = (await as(admin, (tx) => tx`select public.broadcast_tournament(${t}) as r`))[0]!.r;
    expect(r).toEqual({ notified: pre.notify, emailed: pre.email });
    const got = async (u: string) => (await sql`select count(*)::int n from public.notifications where user_id = ${u} and title = 'Nuevo torneo: Copa Anuncio'`)[0]!.n;
    expect(await got(otro)).toBe(1);
    expect(await got(sinCorreo)).toBe(1);
    expect(await got(inscrito)).toBe(0);
    expect(await got(admin)).toBe(0);
    const mails = await sql`select user_id from public.email_outbox where kind = 'anuncio' and ref = ${t}`;
    expect(mails.map((x) => x.user_id)).toContain(otro);
    expect(mails.map((x) => x.user_id)).not.toContain(sinCorreo);
    await expect(as(admin, (tx) => tx`select public.broadcast_tournament(${t})`)).rejects.toThrow(/Ya se avisó/);
    expect((await as(admin, (tx) => tx`select public.broadcast_preview(${t}) as p`))[0]!.p.sent_notified).toBe(r.notified);
  });
});

describe("mazo libre sin registro", () => {
  it("la carta prohibida se reporta al juez: no se declara mazo ni llegan recordatorios; las reglas se ajustan si nadie ha registrado", async () => {
    const org = await newUser("org_honor");
    await sql`insert into public.platform_roles (user_id, role) values (${org}, 'organizer')`;
    const p1 = await newUser("honor_uno");
    const t = (await as(org, (tx) => tx`select public.create_tournament(${sql.json({
      name: "Copa Honor", category: "casual", format: "swiss", swiss_rounds: 1, deck_policy: "libre",
      restrictions: { bannedCards: ["Darkrai"] }, starts_at: new Date(Date.now() + 5 * 3_600_000).toISOString(),
    })}) as id`))[0]!.id;
    await as(org, (tx) => tx`select public.publish_tournament(${t})`);
    await as(p1, (tx) => tx`select public.register(${t})`);
    // Con la inscripción abierta y sin mazos registrados, se puede pasar a "sin registro" y se avisa al inscrito.
    await as(org, (tx) => tx`select public.update_tournament(${t}, ${sql.json({ deck_policy: "libre", restrictions: { bannedCards: ["Darkrai"], reportOnly: true } })})`);
    expect((await sql`select restrictions from public.tournaments where id = ${t}`)[0]!.restrictions).toEqual({ bannedCards: ["Darkrai"], reportOnly: true });
    expect((await sql`select count(*)::int n from public.notifications where user_id = ${p1} and title = 'Cambiaron las reglas de mazo de Copa Honor'`)[0]!.n).toBe(1);
    await expect(as(p1, (tx) => tx`select public.declare_deck(${t}, 1, 'Cualquiera', ${`${t}/${p1}/x.jpg`})`)).rejects.toThrow(/no pide declarar/);
    await sql`select public._deck_reminders()`;
    expect((await sql`select count(*)::int n from public.email_outbox where user_id = ${p1} and kind = 'mazo'`)[0]!.n).toBe(0);
    // El formato sigue bloqueado con la inscripción abierta.
    await expect(as(org, (tx) => tx`select public.update_tournament(${t}, ${sql.json({ format: "single_elim" })})`)).rejects.toThrow(/inscripción abierta/);
  });
});

describe("medallas", () => {
  it("valida la gema, pide medallas para entrar, arma vitrina y título y cierra la temporada", async () => {
    const org = await newUser("org_medallas");
    await sql`insert into public.platform_roles (user_id, role) values (${org}, 'superadmin')`;
    const [a, b] = [await newUser("medalla_a"), await newUser("medalla_b")];
    const create = (extra: object) => as(org, (tx) => tx`select public.create_tournament(${sql.json({
      name: "Copa Gema", category: "comunitario", format: "swiss", swiss_rounds: 1, starts_at: new Date(Date.now() + 5 * 60_000).toISOString(), ...extra,
    })}) as id`);
    // La gema no repite la forma de la base ni el color con el que empieza el degradado.
    await expect(create({ medal: { gem: "rombo", color: "cian", gradient: "lc" } })).rejects.toThrow(/misma forma/);
    await expect(create({ medal: { gem: "circulo", color: "lima", gradient: "iso" } })).rejects.toThrow(/empieza el degradado/);
    await expect(create({ medal: { gem: "trapecio", color: "cian", gradient: "lc" } })).rejects.toThrow(/forma de la gema/);
    const t = (await create({ medal: { gem: "triangulo", color: "violeta", gradient: "cv" } }))[0]!.id;
    // La misma gema no se repite en la categoría y temporada.
    await expect(create({ name: "Copa Gemela", medal: { gem: "triangulo", color: "violeta", gradient: "lc" } })).rejects.toThrow(/ya la usa/);
    await as(org, (tx) => tx`select public.publish_tournament(${t})`);
    for (const p of [a, b]) { await as(p, (tx) => tx`select public.register(${t})`); await as(p, (tx) => tx`select public.checkin(${t})`); }
    await startTournament(sql, t, org);
    await playRound(t, (x) => (x === a ? "a" : "b"));
    await nextRound(sql, t, org);
    const won = await sql`select * from public.medals where tournament_id = ${t} order by edition`;
    expect(won.map((m) => [m.tier, m.spec.gem, m.spec.color, m.spec.gradient])).toEqual([["campeon", "triangulo", "violeta", "cv"], ["top", "triangulo", "violeta", "cv"]]);

    // Torneo que pide 1 medalla Top de comunitario o superior: b la tiene (top), un jugador nuevo no.
    const gated = (await create({ name: "Copa Élite", medal: { gem: "cuadrado", color: "blanco", gradient: "lc" }, req_medals: 1 }))[0]!.id;
    await as(org, (tx) => tx`select public.publish_tournament(${gated})`);
    const c = await newUser("medalla_c");
    await expect(as(c, (tx) => tx`select public.register(${gated})`)).rejects.toThrow(/1 medalla Top de torneos comunitarios/);
    expect((await as(b, (tx) => tx`select public.register(${gated}) as s`))[0]!.s).toBe("registered");
    const prog = (await as(c, (tx) => tx`select public.my_requirement_progress(${gated}) as p`))[0]!.p;
    expect(prog).toMatchObject({ top_medals: 0, meets: false });

    // Vitrina: hasta 3 medallas propias. Título: solo campeón o top.
    const mine = won.find((m) => m.user_id === a)!;
    await as(a, (tx) => tx`select public.set_showcase(${[mine.id]}::uuid[])`);
    await expect(as(b, (tx) => tx`select public.set_showcase(${[mine.id]}::uuid[])`)).rejects.toThrow(/propias/);
    await as(a, (tx) => tx`select public.set_title_medal(${mine.id}, 'b')`);
    expect((await sql`select showcase, title_medal_id, title_form from public.profiles where id = ${a}`)[0]).toMatchObject({ showcase: [mine.id], title_medal_id: mine.id, title_form: "b" });

    // Cierre de temporada: medalla por rango más alto, solo para quien jugó en ella.
    await sql`insert into public.seasons (id, name, starts_at, ends_at) values (99, 'Temporada 99', now() - interval '90 days', now() - interval '1 day')`;
    await sql`update public.tournaments set season_id = 99 where id = ${t}`;
    await sql`insert into public.player_seasons (season_id, user_id, highest_rank) values (99, ${a}, 5), (99, ${b}, 1), (99, ${c}, 4)`;
    await expect(as(a, (tx) => tx`select public.close_season(99)`)).rejects.toThrow();
    expect((await as(org, (tx) => tx`select public.close_season(99) as n`))[0]!.n).toBe(2);
    const season = await sql`select user_id, tier, spec from public.medals where kind = 'temporada' and season_id = 99`;
    expect(Object.fromEntries(season.map((m) => [m.user_id, m.tier]))).toEqual({ [a]: "campeon", [b]: "participante" });
    expect(season[0]!.spec).toMatchObject({ base: "estrelladoble", ribbon: ["cian", "violeta"] });
    await expect(as(org, (tx) => tx`select public.close_season(99)`)).rejects.toThrow(/ya está cerrada/);
  });
});
