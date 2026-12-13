// Reta · lógica del servidor que necesita el motor del torneo.
// Corre en la función "core" de Supabase (Deno) y en las pruebas locales (Node), siempre con conexión directa a Postgres.
// Las reglas viven en packages/torneo; aquí solo se leen datos, se llama al motor y se guardan resultados.
import * as E from "./engine.js";

// deno-lint-ignore no-explicit-any
type Sql = any;
// deno-lint-ignore no-explicit-any
type Row = Record<string, any>;

export class UserError extends Error {}

const HOUR = 3_600_000;
const MIN = 60_000;

// ───────────── Lectura ─────────────

async function loadTournament(sql: Sql, id: string, lock = false): Promise<Row> {
  const [t] = lock
    ? await sql`select * from public.tournaments where id = ${id} for update`
    : await sql`select * from public.tournaments where id = ${id}`;
  if (!t) throw new UserError("No encontramos ese torneo.");
  return t;
}

async function isStaff(sql: Sql, tournamentId: string, uid: string): Promise<boolean> {
  const [r] = await sql`select public.is_staff(${tournamentId}::uuid, ${uid}::uuid) as ok`;
  return !!r?.ok;
}

/** Resultados confirmados del torneo en el formato del motor. */
async function engineMatches(sql: Sql, tournamentId: string, stage?: "swiss" | "top"): Promise<{ records: E.MatchRecord[]; rows: Row[] }> {
  const rows: Row[] = await sql`
    select m.*, r.number as round_number, r.stage
    from public.matches m join public.rounds r on r.id = m.round_id
    where m.tournament_id = ${tournamentId} and m.status = 'confirmed'
      ${stage ? sql`and r.stage = ${stage}` : sql``}
    order by r.number, m.table_no`;
  const records = rows.map((m) => ({
    round: m.round_number,
    a: m.a,
    b: m.b,
    gamesA: m.games_a,
    gamesB: m.games_b,
    gameDraws: m.game_draws,
    doubleLoss: m.double_loss,
  }));
  return { records, rows };
}

async function players(sql: Sql, tournamentId: string): Promise<Row[]> {
  return sql`
    select r.*, p.username from public.registrations r left join public.profiles p on p.id = r.user_id
    where r.tournament_id = ${tournamentId} and r.status in ('checked_in', 'dropped')
      and (r.status = 'checked_in' or exists (select 1 from public.matches m where r.id in (m.a, m.b)))
    order by r.created_at`;
}

/** Grupos armados (group_no) en orden fijo de inscripción: el calendario de todos contra todos no cambia entre rondas. */
function groupsOf(regs: Row[]): string[][] {
  const out: string[][] = [];
  for (const r of regs) {
    if (r.group_no === null || r.group_no === undefined) continue;
    (out[r.group_no] ??= []).push(r.id);
  }
  return out.map((g) => g ?? []);
}

/** Rondas que tendrá el torneo con los jugadores presentes (para completar las jornadas al empezar). */
function plannedRounds(t: Row, players: number, groupRounds: number): number {
  switch (t.format) {
    case "swiss": return t.swiss_rounds;
    case "swiss_topcut": return t.swiss_rounds + E.eliminationRounds(Math.min(t.top_cut, players));
    case "single_elim": return E.eliminationRounds(players);
    case "groups": return groupRounds + E.eliminationRounds(Math.min(players, t.group_count * t.group_advance));
    default: return t.swiss_rounds;
  }
}

/** Ventana con ronda diaria a hora fija. */
const isFixed = (t: Row) => t.pace?.kind === "ventana" && !!t.pace?.fixed;

/** Hora base del torneo ("HH:MM") si las mesas salen con hora; null = cada mesa acuerda la suya. */
function playAtOf(t: Row): string | null {
  const v = t.pace?.kind === "ventana" ? t.pace?.playAt : null;
  return typeof v === "string" && E.parsePlayAt(v) ? v : null;
}

/** Disponibilidad de cada inscrito dentro de una ronda (bloques que empiezan y terminan dentro de [from, to]). */
async function roundAvailability(sql: Sql, t: Row, regs: Row[], from: number, to: number): Promise<Map<string, number[]>> {
  const users = regs.map((r) => r.user_id).filter(Boolean);
  if (!users.length) return new Map();
  const rows: Row[] = await sql`
    select user_id, slots from public.tournament_availability where tournament_id = ${t.id} and user_id in ${sql(users)}`;
  const byUser = new Map<string, number[]>(rows.map((r) => [r.user_id, ((r.slots ?? []) as (string | Date)[])
    .map((x) => new Date(x).getTime()).filter((x) => x >= from && x + HOUR <= to)]));
  return new Map(regs.map((r) => [r.id as string, byUser.get(r.user_id) ?? []]));
}

/** Para emparejar: disponibilidad de la ronda que está por salir (solo si el torneo fija hora a las mesas). */
async function pairingAvailability(sql: Sql, t: Row, number: number, bestOf: number, regs: Row[]): Promise<Map<string, number[]> | undefined> {
  if (!playAtOf(t)) return undefined;
  const clock = roundClock(t, number, bestOf, Date.now());
  return roundAvailability(sql, t, regs, clock.startsAt, clock.endsAt);
}

function label(reg: Row | undefined): string {
  return reg?.username ?? reg?.guest_name ?? "Jugador";
}

// ───────────── Rondas ─────────────

function roundMinutes(t: Row, bestOf: number): number {
  return t.round_minutes ?? (bestOf === 3 ? E.TIMING.round.bo3 : E.TIMING.round.bo1);
}

/** Cuándo termina la ronda: reloj en vivo, jornada o plazo por ventana. */
function roundClock(t: Row, number: number, bestOf: number, now: number): { startsAt: number; endsAt: number } {
  const pace = t.pace as { kind: string; windowHours?: number; fixed?: boolean; sessions?: { startsAt: string; rounds: number[] }[] };
  if (pace.kind === "ventana") {
    const hours = pace.windowHours ?? E.WINDOW.defaultHours;
    // Hora fija: cierra a la hora de inicio del torneo (motor: fixedRoundDeadline).
    if (pace.fixed) return { startsAt: now, endsAt: E.fixedRoundDeadline(new Date(t.starts_at).getTime(), hours, now) };
    return { startsAt: now, endsAt: now + hours * HOUR };
  }
  if (pace.kind === "jornadas") {
    const session = pace.sessions?.find((s) => s.rounds.includes(number));
    const sessionStart = session ? Date.parse(session.startsAt) : now;
    const startsAt = Math.max(now, sessionStart);
    return { startsAt, endsAt: startsAt + roundMinutes(t, bestOf) * MIN };
  }
  return { startsAt: now, endsAt: now + roundMinutes(t, bestOf) * MIN };
}

/** "sáb 12 dic, 18:00" en hora del centro de México. */
function deadlineText(ms: number): string {
  const f = new Intl.DateTimeFormat("es-MX", { timeZone: "America/Mexico_City", weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false });
  const p = Object.fromEntries(f.formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  return `${p.weekday} ${p.day} ${p.month}, ${p.hour}:${p.minute}`.replace(/\./g, "");
}

async function createRound(sql: Sql, t: Row, number: number, stage: "swiss" | "top", pairings: E.Pairing[], seed: string, regs: Map<string, Row>) {
  const bestOf = stage === "top" ? t.top_best_of : t.swiss_best_of;
  const clock = roundClock(t, number, bestOf, Date.now());
  // Por ventana con hora base: cada mesa sale con hora (motor: pickMatchTime).
  const playAt = playAtOf(t);
  const avail = playAt ? await roundAvailability(sql, t, [...regs.values()], clock.startsAt, clock.endsAt) : null;
  const [round] = await sql`
    insert into public.rounds (tournament_id, number, stage, best_of, seed, started_at, ends_at)
    values (${t.id}, ${number}, ${stage}, ${bestOf}, ${seed}, ${new Date(clock.startsAt)}, ${new Date(clock.endsAt)})
    returning *`;
  for (const p of pairings) {
    const bye = p.b === null;
    const [m] = await sql`
      insert into public.matches (tournament_id, round_id, table_no, a, b, status, games_a, games_b, winner, confirmed_at, confirmed_how)
      values (${t.id}, ${round.id}, ${p.table}, ${p.a}, ${p.b}, ${bye ? "confirmed" : "pending"},
              ${bye ? Math.ceil(bestOf / 2) : 0}, 0, ${bye ? p.a : null}, ${bye ? new Date() : null}, ${bye ? "bye" : null})
      returning id`;
    if (!bye) await sql`insert into public.match_secrets (match_id, password) values (${m.id}, public._gen_password())`;
    let when: E.MatchTime | null = null;
    if (!bye && playAt && avail) {
      when = E.pickMatchTime({ a: avail.get(p.a) ?? [], b: avail.get(p.b!) ?? [], pairedAt: clock.startsAt, deadline: clock.endsAt, playAt });
      await sql`update public.matches set scheduled_at = ${new Date(when.at)}, status = 'scheduled' where id = ${m.id}`;
      await sql`select public._event(${m.id}::uuid, 'hora_fijada', ${sql.json({ hora: new Date(when.at).toISOString(), origen: when.source })})`;
    }
    const a = regs.get(p.a);
    const b = p.b ? regs.get(p.b) : undefined;
    const title = bye ? `Ronda ${number}: bye` : `Ronda ${number}: Mesa ${p.table} contra ${label(b)}`;
    // El cambio de formato se avisa en la mesa: el top cut suele jugarse a otra cantidad de partidas.
    const rule = bestOf === 3 ? "al mejor de 3, gana quien gane 2 partidas" : "una sola partida";
    // Por ventana el aviso dice hasta cuándo hay para jugar.
    const until = when
      ? ` Juegan el ${deadlineText(when.at)}${when.source === "comun" ? " (los dos marcaron esa hora)" : ""}. Te llega la invitación a tu calendario.`
      : t.pace?.kind === "ventana" ? ` Tienes hasta el ${deadlineText(clock.endsAt)} para jugarla.` : "";
    const body = bye ? "Esta ronda no juegas: sumas la victoria."
      : (stage === "top" ? `${t.name} · ${t.format === "groups" ? "Play offs" : "Top cut"}: ${rule}.` : `${t.name} · ${rule[0]!.toUpperCase()}${rule.slice(1)}.`) + until;
    await sql`select public._notify(${a?.user_id ?? null}::uuid, 'ronda', ${title}, ${body}, ${"/mesa/" + m.id})`;
    if (b) await sql`select public._notify(${b.user_id ?? null}::uuid, 'ronda', ${`Ronda ${number}: Mesa ${p.table} contra ${label(a)}`}, ${body}, ${"/mesa/" + m.id})`;
    if (when) await sql`select public._queue_match_invites(${m.id}::uuid)`;
  }
  await sql`update public.tournaments set current_round = ${number}, stage = ${stage} where id = ${t.id}`;
  return round;
}

async function audit(sql: Sql, tournamentId: string, actor: string | null, action: string, detail: Row = {}) {
  await sql`insert into public.audit_log (tournament_id, actor, action, detail) values (${tournamentId}, ${actor}, ${action}, ${sql.json(detail)})`;
}

/** Aviso (notificación y correo) de que el torneo se juega a menos rondas por los inscritos. */
async function announceAdjustment(tx: Sql, t: Row, regs: Row[], before: { swiss: number; top: number }) {
  const top = t.format === "swiss_topcut" && t.top_cut !== before.top ? (t.top_cut === 2 ? " y el top cut pasa a una final entre los 2 primeros" : ` y el top cut pasa a top ${t.top_cut}`) : "";
  let final = "";
  if (isFixed(t)) {
    const total = t.swiss_rounds + (t.format === "swiss_topcut" ? E.eliminationRounds(t.top_cut) : 0);
    const hours = t.pace.windowHours ?? E.WINDOW.defaultHours;
    final = ` La última ronda sale el ${deadlineText(new Date(t.starts_at).getTime() + (total - 1) * hours * HOUR)}.`;
  }
  const title = `${t.name} se juega a ${t.swiss_rounds} ${t.swiss_rounds === 1 ? "ronda" : "rondas"}`;
  const body = `Hay ${regs.length} jugadores, así que el suizo baja de ${before.swiss} a ${t.swiss_rounds}${top}.${final}`;
  for (const r of regs) {
    if (!r.user_id) continue;
    await tx`select public._notify(${r.user_id}::uuid, 'torneo', ${title}, ${body}, ${"/torneo/" + t.code})`;
    await tx`insert into public.email_outbox (user_id, kind, ref) values (${r.user_id}, 'formato', ${t.id}) on conflict (user_id, kind, ref) do nothing`;
  }
  await tx`select public._notify_staff(${t.id}::uuid, ${title}, ${body}, ${"/staff/torneo/" + t.id})`;
  await audit(tx, t.id, null, "Ajustó las rondas a los inscritos", { jugadores: regs.length, antes: before, rondas: t.swiss_rounds, top: t.top_cut });
}

// ───────────── Acciones ─────────────

/** Empieza el torneo: quedan los que hicieron check-in y sale la ronda 1. */
export async function startTournament(sql: Sql, tournamentId: string, actor: string | null) {
  return sql.begin(async (tx: Sql) => {
    const t = await loadTournament(tx, tournamentId, true);
    if (actor && !(await isStaff(tx, tournamentId, actor))) throw new UserError("Solo el staff del torneo puede empezarlo.");
    if (t.status !== "registration") throw new UserError("El torneo no está en inscripción.");
    // Cierra el check-in: faltas, lugares para la lista de espera presente (en SQL, misma transacción).
    const [{ closed }] = await tx`select public._close_checkin(${tournamentId}) as closed`;
    await tx`update public.registrations r set rank_at_start = public._rank_index(public._user_pr(r.user_id))
             where tournament_id = ${tournamentId} and status = 'checked_in'`;
    const regs = await players(tx, tournamentId);
    if (regs.length < 2) throw new UserError("Se necesitan al menos 2 jugadores con check-in.");
    const byId = new Map<string, Row>(regs.map((r) => [r.id, r]));
    const seed = `${t.lot_seed}:1`;
    // Pocos inscritos: rondas y top cut se ajustan a los que juegan (motor: adjustForPlayers).
    const before = { swiss: t.swiss_rounds, top: t.top_cut };
    const adj = t.auto_rounds ? E.adjustForPlayers({ format: t.format, swissRounds: t.swiss_rounds, topCut: t.top_cut, players: regs.length }) : null;
    if (adj?.changed) { t.swiss_rounds = adj.swissRounds; t.top_cut = adj.topCut; }
    let pairings: E.Pairing[];
    let stage: "swiss" | "top";
    let groupRounds = 0;
    if (t.format === "single_elim") {
      const order = E.shuffle(regs.map((r) => r.id as string), E.seededRandom(seed));
      pairings = E.firstEliminationRound(order);
      stage = "top";
    } else if (t.format === "groups") {
      // Siembra: por rango al empezar (sorteo entre iguales) y reparto en serpiente.
      const shuffled = E.shuffle(regs.map((r) => r.id as string), E.seededRandom(seed));
      const seeded = [...shuffled].sort((x, y) => (byId.get(y)!.rank_at_start ?? 0) - (byId.get(x)!.rank_at_start ?? 0));
      const assigned = E.assignGroups(seeded, E.effectiveGroups(regs.length, t.group_count));
      assigned.forEach((g, gi) => g.forEach((id) => { byId.get(id)!.group_no = gi; }));
      for (const [gi, g] of assigned.entries()) {
        await tx`update public.registrations set group_no = ${gi} where id in ${tx(g)}`;
      }
      const groups = groupsOf(regs);
      groupRounds = Math.max(...groups.map((g) => E.groupRoundCount(g.length)));
      t.swiss_rounds = groupRounds;
      pairings = E.groupStageRound(groups, 1);
      stage = "swiss";
    } else {
      const availability = await pairingAvailability(tx, t, 1, t.swiss_best_of, regs);
      pairings = E.pairSwissRound({ players: regs.map((r) => ({ id: r.id })), matches: [], seed, availability }).pairings;
      stage = "swiss";
    }
    // Por jornadas, las rondas finales que falten (top cut, play offs) van a la última jornada.
    if (t.pace?.kind === "jornadas" && Array.isArray(t.pace.sessions)) {
      t.pace = { ...t.pace, sessions: E.completeSessions(t.pace.sessions, plannedRounds(t, regs.length, groupRounds)) };
    }
    await tx`update public.tournaments set status = 'running', started_at = now(), swiss_rounds = ${t.swiss_rounds}, top_cut = ${t.top_cut},
             pace = ${tx.json(t.pace)} where id = ${tournamentId}`;
    await createRound(tx, t, 1, stage, pairings, seed, byId);
    if (adj?.changed) await announceAdjustment(tx, t, regs, before);
    await audit(tx, tournamentId, actor, "Empezó el torneo", { jugadores: regs.length, ...closed, ...(groupRounds ? { grupos: groupsOf(regs).length } : {}) });
    return { round: 1, tables: pairings.length };
  });
}

/** Cierra la ronda actual y empareja la siguiente, pasa al top cut o termina el torneo. */
export async function nextRound(sql: Sql, tournamentId: string, actor: string | null) {
  return sql.begin(async (tx: Sql) => {
    const t = await loadTournament(tx, tournamentId, true);
    if (actor && !(await isStaff(tx, tournamentId, actor))) throw new UserError("Solo el staff del torneo puede emparejar.");
    if (t.status !== "running") throw new UserError("El torneo no está en curso.");
    const [round] = await tx`select * from public.rounds where tournament_id = ${tournamentId} and number = ${t.current_round}`;
    const [{ pending }] = await tx`select count(*)::int as pending from public.matches where round_id = ${round.id} and status <> 'confirmed'`;
    if (pending > 0) throw new UserError(`Faltan ${pending} mesas por confirmar.`);
    if (actor && !E.canReleaseNextRound({ fixed: isFixed(t), allConfirmed: true, now: Date.now(), roundEndsAt: new Date(round.ends_at).getTime() })) {
      throw new UserError(`Ronda diaria a hora fija: la siguiente sale el ${deadlineText(new Date(round.ends_at).getTime())}.`);
    }
    await tx`update public.rounds set status = 'closed', closed_at = now() where id = ${round.id}`;

    const regs = await players(tx, tournamentId);
    const byId = new Map<string, Row>(regs.map((r) => [r.id, r]));
    const number = t.current_round + 1;
    const seed = `${t.lot_seed}:${number}`;

    if (round.stage === "swiss") {
      const { records } = await engineMatches(tx, tournamentId, "swiss");
      const engPlayers = regs.map((r) => ({ id: r.id as string, dropped: r.status === "dropped" }));
      // Si ya no quedan al menos 2 jugadores activos (retiros, ausencias), el suizo termina aquí.
      const active = engPlayers.filter((p) => !p.dropped).length;
      if (t.format === "groups") {
        const groups = groupsOf(regs);
        const dropped = new Set(engPlayers.filter((p) => p.dropped).map((p) => p.id));
        if (t.current_round < t.swiss_rounds && active >= 2) {
          const pairings = E.groupStageRoundActive(groups, number, dropped);
          await createRound(tx, t, number, "swiss", pairings, seed, byId);
          await audit(tx, tournamentId, actor, `Emparejó la ronda ${number}`, { mesas: pairings.length });
          return { round: number, stage: "swiss" };
        }
        // Play offs: tabla de cada grupo (sin retirados) y cruce de grupos.
        const ranked = groups.map((g) => E.computeStandings(
          g.map((id) => ({ id, dropped: dropped.has(id) })),
          records.filter((m) => g.includes(m.a) && (m.b === null || g.includes(m.b))),
          { lotSeed: t.lot_seed },
        ).filter((s) => !s.dropped).map((s) => s.playerId));
        const seeds = E.playoffSeeds(ranked, t.group_advance);
        if (seeds.length >= 2) {
          const pairings = E.playoffFirstRound(ranked, t.group_advance);
          await createRound(tx, t, number, "top", pairings, seed, byId);
          await audit(tx, tournamentId, actor, "Empezaron los play offs", { jugadores: seeds.length });
          return { round: number, stage: "top" };
        }
        return finalizeInTx(tx, t, actor);
      }
      if (t.current_round < t.swiss_rounds && active >= 2) {
        const availability = await pairingAvailability(tx, t, number, t.swiss_best_of, regs);
        const { pairings } = E.pairSwissRound({ players: engPlayers, matches: records, seed, availability });
        await createRound(tx, t, number, "swiss", pairings, seed, byId);
        await audit(tx, tournamentId, actor, `Emparejó la ronda ${number}`, { mesas: pairings.length });
        return { round: number, stage: "swiss" };
      }
      if (t.format === "swiss_topcut" && t.top_cut >= 2) {
        const standings = E.computeStandings(engPlayers, records, { lotSeed: t.lot_seed });
        const top = standings.filter((s) => !s.dropped).slice(0, t.top_cut).map((s) => s.playerId);
        if (top.length >= 2) {
          const pairings = E.firstEliminationRound(top);
          await createRound(tx, t, number, "top", pairings, seed, byId);
          await audit(tx, tournamentId, actor, "Empezó el top cut", { jugadores: top.length });
          return { round: number, stage: "top" };
        }
      }
      return finalizeInTx(tx, t, actor);
    }

    // Eliminación: pasan los ganadores en el orden de sus mesas.
    const winners: string[] = (await tx`
      select winner from public.matches where round_id = ${round.id} order by table_no`).map((m: Row) => m.winner);
    if (winners.some((w) => !w)) throw new UserError("En eliminación cada mesa necesita un ganador.");
    if (winners.length === 1) return finalizeInTx(tx, t, actor);
    const pairings = E.nextEliminationRound(winners);
    await createRound(tx, t, number, "top", pairings, seed, byId);
    await audit(tx, tournamentId, actor, `Emparejó la ronda ${number}`, { mesas: pairings.length });
    return { round: number, stage: "top" };
  });
}

/** Posiciones finales: top cut por la ronda en que cayó cada quien, el resto por la tabla del suizo. */
function finalPlacements(t: Row, regs: Row[], swiss: E.Standing[] | null, topRows: Row[]): Map<string, number> {
  const out = new Map<string, number>();
  const swissRank = new Map<string, number>((swiss ?? []).map((s) => [s.playerId, s.rank]));
  if (topRows.length > 0) {
    const roundsInTop = [...new Set(topRows.map((m) => m.round_number))].sort((a, b) => a - b);
    const totalTopRounds = roundsInTop.length;
    const eliminatedIn = new Map<string, number | null>();
    for (const m of topRows) {
      const idx = roundsInTop.indexOf(m.round_number) + 1;
      for (const p of [m.a, m.b]) {
        if (!p) continue;
        if (!eliminatedIn.has(p)) eliminatedIn.set(p, null);
        if (m.winner && m.winner !== p) eliminatedIn.set(p, idx);
      }
    }
    const topPlayers = [...eliminatedIn.keys()].sort((x, y) => {
      const px = E.eliminationPlacement(totalTopRounds, eliminatedIn.get(x) ?? null).from;
      const py = E.eliminationPlacement(totalTopRounds, eliminatedIn.get(y) ?? null).from;
      return px - py || (swissRank.get(x) ?? 999) - (swissRank.get(y) ?? 999) || E.hashString(t.lot_seed + x) - E.hashString(t.lot_seed + y);
    });
    topPlayers.forEach((p, i) => out.set(p, i + 1));
  }
  const rest = (swiss ?? []).filter((s) => !out.has(s.playerId)).map((s) => s.playerId);
  for (const p of rest) out.set(p, out.size + 1);
  for (const r of regs) if (!out.has(r.id)) out.set(r.id, out.size + 1);
  return out;
}

/** Termina el torneo: posiciones, PR, medallas y títulos. Solo el servidor calcula esto. */
async function finalizeInTx(tx: Sql, t: Row, actor: string | null) {
  const regs = await players(tx, t.id);
  const all = await engineMatches(tx, t.id);
  const swissRecords = all.records.filter((_, i) => all.rows[i]!.stage === "swiss");
  const swiss = swissRecords.length > 0 || t.format !== "single_elim"
    ? E.computeStandings(regs.map((r) => ({ id: r.id, dropped: r.status === "dropped" })), swissRecords, { lotSeed: t.lot_seed })
    : null;
  const topRows = all.rows.filter((m) => m.stage === "top");
  const placementRaw = finalPlacements(t, regs, swiss, topRows);
  const accountPlayers = regs.filter((r) => r.user_id).length;
  // Rondas suizas que tuvo el torneo: quien lo dejó antes recibe derrota por cada una que no jugó.
  const swissTotal = new Set(all.rows.filter((m) => m.stage === "swiss").map((m) => m.round_id)).size;
  const season: number | null = t.season_id;
  const weekAgo = new Date(new Date(t.started_at ?? Date.now()).getTime() - 7 * 24 * HOUR);
  const finishedAt = new Date();
  // Expulsados por el juez: el torneo no les da PR ni medallas (motor: tournamentPR con expelled).
  const expelled = new Set<string>((await tx`
    select user_id from public.sanctions where tournament_id = ${t.id} and kind = 'expulsion'`).map((x: Row) => x.user_id));
  // Los expulsados quedan al final de la tabla, en el orden que traían.
  const placement = new Map<string, number>();
  const order = [...placementRaw].sort((x, y) => x[1] - y[1]).map(([id]) => id);
  const isOut = (id: string) => expelled.has(regs.find((r) => r.id === id)?.user_id);
  [...order.filter((id) => !isOut(id)), ...order.filter(isOut)].forEach((id, i) => placement.set(id, i + 1));

  // Medallas del torneo (motor: medalTier y tournamentMedalSpec): solo quien terminó; quien abandonó o fue expulsado, no.
  const medals = await tournamentMedals(tx, t, regs, placement, expelled);
  for (const r of regs) {
    const mine = all.rows.filter((m) => m.a === r.id || m.b === r.id);
    let wins = 0, losses = 0, draws = 0;
    const winsAgainst: string[] = [];
    const seasonMatches: E.SeasonMatch[] = [];
    for (const m of mine) {
      const rivalReg = m.a === r.id ? m.b : m.a;
      const rival = rivalReg ? regs.find((x) => x.id === rivalReg) : undefined;
      let result: "win" | "loss" | "draw" | "bye";
      if (m.b === null) { wins++; result = "bye"; }
      else if (m.double_loss) { losses++; result = "loss"; }
      else if (m.winner === r.id) { wins++; result = "win"; winsAgainst.push(rival?.user_id ?? rivalReg); }
      else if (m.winner) { losses++; result = "loss"; }
      else { draws++; result = "draw"; }
      seasonMatches.push({
        at: new Date(m.confirmed_at ?? m.created_at).getTime(),
        result,
        ownRankIndex: r.rank_at_start ?? 0,
        opponentRankIndex: rival?.user_id ? rival.rank_at_start ?? 0 : null,
      });
    }
    const place = placement.get(r.id)!;
    const swissPlayed = mine.filter((m) => m.stage === "swiss").length;
    const unplayed = E.unplayedSwissRounds(r.status === "dropped", swissTotal, swissPlayed);
    let prDelta = 0;
    let breakdown: Row = {};
    let fresh: string[] = [];

    if (r.user_id && season !== null) {
      const prior: Row = {};
      const previous = await tx`
        select coalesce(rv.user_id::text, rv.id::text) as rival, count(*)::int as n
        from public.matches m
        join public.registrations me on me.id = m.winner and me.user_id = ${r.user_id}
        join public.registrations rv on rv.id = case when m.a = me.id then m.b else m.a end
        where m.tournament_id <> ${t.id} and m.status = 'confirmed' and m.confirmed_at >= ${weekAgo}
        group by 1`;
      for (const p of previous) prior[p.rival] = p.n;
      const countable = E.countableWins(winsAgainst, prior) + mine.filter((m) => m.b === null).length;
      const isExpelled = expelled.has(r.user_id);
      const pr = E.tournamentPR({ category: t.category, accountPlayers, wins: countable, losses, draws, placement: place, unplayedRounds: unplayed, expelled: isExpelled });
      breakdown = { ...pr, victoriasContadas: countable, rondasSinJugar: unplayed };
      const [ps] = await tx`
        insert into public.player_seasons (season_id, user_id) values (${season}, ${r.user_id})
        on conflict (season_id, user_id) do update set season_id = excluded.season_id returning *`;
      if (pr.eligible) {
        const next = E.applyPRDelta(ps.pr, pr.total, ps.highest_rank);
        prDelta = next - ps.pr;
        const rank = E.rankFromPR(next).index;
        await tx`update public.player_seasons set pr = ${next}, highest_rank = greatest(highest_rank, ${rank})
                 where season_id = ${season} and user_id = ${r.user_id}`;
      }
      // Las medallas de logros (Geoda, Savia...) ya no se entregan: ahora cada torneo da su medalla (abajo).
    }
    await tx`
      insert into public.results (registration_id, tournament_id, user_id, placement, wins, losses, draws, pr_delta, pr_breakdown, new_medals, created_at)
      values (${r.id}, ${t.id}, ${r.user_id}, ${place}, ${wins}, ${losses}, ${draws}, ${prDelta}, ${tx.json(breakdown)}, ${fresh}, ${finishedAt})
      on conflict (registration_id) do update set placement = excluded.placement, wins = excluded.wins, losses = excluded.losses,
        draws = excluded.draws, pr_delta = excluded.pr_delta, pr_breakdown = excluded.pr_breakdown, new_medals = excluded.new_medals`;
    if (r.user_id) {
      const md = medals.get(r.id);
      const medalText = md ? ` · Medalla ${E.TIER_LABEL[md.tier as E.MedalTier].toLowerCase()}` : "";
      await tx`select public._notify(${r.user_id}::uuid, 'resultado', ${`Terminaste ${place}.º en ${t.name}`},
        ${`${prDelta >= 0 ? "+" : ""}${prDelta} PR${medalText}`}, ${"/resultado/" + t.id})`;
    }
  }
  for (const [regId, md] of medals) {
    const r = regs.find((x) => x.id === regId)!;
    await tx`
      insert into public.medals (user_id, kind, tournament_id, season_id, tier, name, subtitle, placement, edition, total, spec, earned_at)
      values (${r.user_id}, 'torneo', ${t.id}, ${t.season_id}, ${md.tier}, ${md.name}, ${md.subtitle}, ${md.placement}, ${md.edition}, ${md.total}, ${tx.json(md.spec)}, ${finishedAt})
      on conflict do nothing`;
  }
  const [last] = await tx`select id from public.rounds where tournament_id = ${t.id} and number = ${t.current_round}`;
  if (last) await tx`update public.rounds set status = 'closed', closed_at = coalesce(closed_at, now()) where id = ${last.id}`;
  await tx`update public.tournaments set status = 'finished', finished_at = now() where id = ${t.id}`;
  await audit(tx, t.id, actor, "Terminó el torneo", { jugadores: regs.length });
  return { finished: true };
}

type MedalAward = { tier: string; name: string; subtitle: string | null; placement: number; edition: number; total: number; spec: E.MedalSpec };

/** Medalla de cada quien terminó, numerada por lugar final. Torneo sin medalla elegida: una válida que no se repita. */
async function tournamentMedals(tx: Sql, t: Row, regs: Row[], placement: Map<string, number>, expelled: Set<string>): Promise<Map<string, MedalAward>> {
  const finishers = regs
    .filter((r) => r.user_id && r.status === "checked_in" && !expelled.has(r.user_id))
    .sort((a, b) => placement.get(a.id)! - placement.get(b.id)!);
  const out = new Map<string, MedalAward>();
  if (!finishers.length) return out;
  const special = !!t.event_badge;
  let cfg = t.medal as E.MedalConfig | null;
  if (!cfg || E.validateMedalConfig(cfg, t.category, special).length) {
    const used: E.UsedCombo[] = await tx`
      select medal->>'gem' as gem, medal->>'color' as color from public.tournaments
      where id <> ${t.id} and status <> 'cancelled' and event_badge is null and medal is not null
        and season_id is not distinct from ${t.season_id} and category = ${t.category}`;
    cfg = E.defaultMedalConfig(t.category, special, used);
  }
  const premiumTop = special ? Number(t.event_badge.premium_top ?? 0) || null : null;
  const top = E.medalTopSize(finishers.length, premiumTop);
  finishers.forEach((r, i) => {
    const tier = E.medalTier(i + 1, finishers.length, t.category, special, premiumTop);
    out.set(r.id, {
      tier, name: special ? String(t.event_badge.name) : t.name, subtitle: special ? (t.event_badge.subtitle ?? t.name) : null,
      placement: placement.get(r.id)!, edition: i + 1, total: finishers.length,
      spec: E.tournamentMedalSpec(t.category, special, cfg!, tier, top, premiumTop !== null),
    });
  });
  return out;
}

/** Historial de la temporada para las medallas (torneos ya terminados, sin el actual). */
async function seasonHistory(tx: Sql, userId: string, season: number, exceptTournament: string): Promise<E.SeasonTournament[]> {
  const rows: Row[] = await tx`
    select res.tournament_id, res.placement, t.category, me.id as reg_id, me.rank_at_start, me.status as reg_status,
      (select count(*)::int from public.rounds ro where ro.tournament_id = t.id and ro.stage = 'swiss') as swiss_total,
      (select count(*)::int from public.registrations x where x.tournament_id = t.id and x.user_id is not null
         and x.status in ('checked_in', 'dropped')) as account_players
    from public.results res
    join public.tournaments t on t.id = res.tournament_id
    join public.registrations me on me.id = res.registration_id
    where res.user_id = ${userId} and t.season_id = ${season} and t.id <> ${exceptTournament}`;
  const out: E.SeasonTournament[] = [];
  for (const r of rows) {
    const ms: Row[] = await tx`
      select m.*, ro.stage, rv.rank_at_start as rival_rank, rv.user_id as rival_user
      from public.matches m join public.rounds ro on ro.id = m.round_id
      left join public.registrations rv on rv.id = case when m.a = ${r.reg_id} then m.b else m.a end
      where m.tournament_id = ${r.tournament_id} and ${r.reg_id} in (m.a, m.b) and m.status = 'confirmed'`;
    const swissMs = ms.filter((m) => m.stage === "swiss");
    const missed = E.unplayedSwissRounds(r.reg_status === "dropped", r.swiss_total, swissMs.length);
    out.push({
      category: r.category,
      accountPlayers: r.account_players,
      placement: r.placement,
      swissRounds: swissMs.length ? swissMs.length + missed : null,
      swissLosses: swissMs.length ? swissMs.filter((m) => m.double_loss || (m.winner && m.winner !== r.reg_id)).length + missed : null,
      matches: ms.map((m) => ({
        at: new Date(m.confirmed_at ?? m.created_at).getTime(),
        result: m.b === null ? "bye" : m.double_loss ? "loss" : m.winner === r.reg_id ? "win" : m.winner ? "loss" : "draw",
        ownRankIndex: r.rank_at_start ?? 0,
        opponentRankIndex: m.rival_user ? m.rival_rank ?? 0 : null,
      })),
    });
  }
  return out;
}

// ───────────── Ritmo por ventana: plazos ─────────────

async function windowActivity(tx: Sql, m: Row, regId: string): Promise<E.WindowActivity> {
  const [reg] = await tx`select user_id from public.registrations where id = ${regId}`;
  const uid = reg?.user_id;
  const [av] = uid ? await tx`select coalesce(array_length(slots, 1), 0) as n from public.availability where match_id = ${m.id} and user_id = ${uid}` : [];
  const [ev] = uid
    ? await tx`select count(*)::int as n from public.match_events where match_id = ${m.id} and actor = ${uid} and kind in ('propuesta', 'acordada')`
    : [{ n: 0 }];
  const checkin = regId === m.a ? m.a_checkin_at : m.b_checkin_at;
  // Con hora fijada solo cuenta llegar entre 30 min antes y la tolerancia después (motor: checkedInOnTime).
  const onTime = E.checkedInOnTime(checkin ? new Date(checkin).getTime() : null, m.scheduled_at ? new Date(m.scheduled_at).getTime() : null);
  return { markedAvailability: (av?.n ?? 0) > 0, proposedOrAccepted: (ev?.n ?? 0) > 0, checkedInAtAgreedTime: onTime };
}

/** Aplica el plazo vencido a las mesas de una ronda por ventana. */
async function resolveWindowRound(tx: Sql, t: Row, round: Row, now: number): Promise<number> {
  const open: Row[] = await tx`
    select * from public.matches where round_id = ${round.id} and status not in ('confirmed', 'disputed') for update`;
  let changed = 0;
  for (const m of open) {
    const deadline = new Date(round.ends_at).getTime() + m.extension_hours * HOUR;
    if (deadline > now || m.b === null) continue;
    const res = E.resolveAtDeadline({
      confirmed: false,
      reported: m.status === "reported" && !!m.reported_by,
      disputeOpen: false,
      agreedTimeSet: !!m.scheduled_at,
      a: await windowActivity(tx, m, m.a),
      b: await windowActivity(tx, m, m.b),
    });
    const win = Math.ceil(round.best_of / 2);
    if (res === "reportado") {
      // Uno reportó y el rival no alcanzó a confirmar: vale el marcador reportado.
      await tx`select public._confirm(${m.id}::uuid, 'auto')`;
    } else if (res === "victoria_a" || res === "victoria_b") {
      await tx`update public.matches set games_a = ${res === "victoria_a" ? win : 0}, games_b = ${res === "victoria_b" ? win : 0},
               game_draws = 0, double_loss = false where id = ${m.id}`;
      await tx`select public._confirm(${m.id}::uuid, 'plazo')`;
      // Quien no se presentó sale del torneo.
      await tx`select public._drop_absent(${res === "victoria_a" ? m.b : m.a}::uuid, ${round.number}::int)`;
    } else if (res === "derrota_doble" && round.stage === "swiss") {
      await tx`update public.matches set games_a = 0, games_b = 0, game_draws = 0, double_loss = true where id = ${m.id}`;
      await tx`select public._confirm(${m.id}::uuid, 'plazo')`;
      await tx`select public._drop_absent(${m.a}::uuid, ${round.number}::int)`;
      await tx`select public._drop_absent(${m.b}::uuid, ${round.number}::int)`;
    } else {
      // Los dos estuvieron activos y no hay resultado: cada uno dice qué pasó (motor: resolveUnplayed).
      const due = new Date(now + E.WINDOW.answerMinutes * MIN);
      await tx`update public.matches set status = 'disputed', answers_due_at = ${due} where id = ${m.id}`;
      await tx`insert into public.cases (tournament_id, match_id, kind) values (${t.id}, ${m.id}, 'plazo')`;
      const hh = deadlineText(due.getTime()).split(", ")[1];
      for (const reg of [m.a, m.b]) {
        const [u] = await tx`select user_id from public.registrations where id = ${reg}`;
        if (!u?.user_id) continue;
        await tx`select public._notify(${u.user_id}::uuid, 'mesa', ${`Tu mesa ${m.table_no} quedó sin resultado`},
          ${`${t.name} · Di qué pasó antes de las ${hh}: Gané, Perdí o No jugamos. Si nadie responde, cuenta como ${round.stage === "top" ? "victoria del mejor sembrado" : "empate"}.`},
          ${"/mesa/" + m.id})`;
        await tx`insert into public.email_outbox (user_id, kind, ref) values (${u.user_id}, 'mesa', ${m.id}) on conflict (user_id, kind, ref) do nothing`;
      }
    }
    await tx`insert into public.match_events (match_id, kind, data) values (${m.id}, 'plazo vencido', ${tx.json({ resultado: res })})`;
    changed++;
  }
  return changed;
}

/** Mesas sin resultado: con las dos respuestas o al pasar la hora, se resuelven con la regla del motor. */
async function resolveAnswers(tx: Sql, t: Row, round: Row, now: number): Promise<number> {
  const waiting: Row[] = await tx`
    select * from public.matches where round_id = ${round.id} and status = 'disputed' and answers_due_at is not null for update`;
  if (!waiting.length) return 0;
  // Mejor sembrado: el de mejor lugar en la tabla del suizo.
  const regs = await players(tx, t.id);
  const { records } = await engineMatches(tx, t.id, "swiss");
  const rank = new Map(E.computeStandings(regs.map((r) => ({ id: r.id, dropped: r.status === "dropped" })), records, { lotSeed: t.lot_seed }).map((s) => [s.playerId, s.rank]));
  let n = 0;
  for (const m of waiting) {
    const both = m.answer_a !== null && m.answer_b !== null;
    if (!both && now < new Date(m.answers_due_at).getTime()) continue;
    const better = (rank.get(m.a) ?? 999) <= (rank.get(m.b) ?? 999) ? "a" : "b";
    const res = E.resolveUnplayed({ stage: round.stage, a: m.answer_a, b: m.answer_b, betterSeed: better });
    const win = Math.ceil(round.best_of / 2);
    await tx`update public.matches set games_a = ${res.outcome === "a" ? win : 0}, games_b = ${res.outcome === "b" ? win : 0},
             game_draws = 0, double_loss = false where id = ${m.id}`;
    await tx`select public._confirm(${m.id}::uuid, 'plazo')`;
    const who = res.outcome === "empate" ? "Empate" : `Gana ${label(regs.find((r) => r.id === (res.outcome === "a" ? m.a : m.b)))}`;
    const why = { acuerdo: "los dos dijeron lo mismo", uno_respondio: "respondió un jugador", sin_respuesta: "nadie respondió", contradiccion: "se contradijeron; el juez lo revisa" }[res.how];
    const text = `${who}: ${why}.`;
    if (res.review) {
      await tx`update public.cases set status = 'review' where match_id = ${m.id} and kind = 'plazo' and status <> 'resolved'`;
      await tx`select public._notify_staff(${t.id}::uuid, ${`Revisión: mesa ${m.table_no} de ${t.name}`},
        ${`Los jugadores se contradijeron. Quedó ${res.outcome === "empate" ? "empate" : "para el mejor sembrado"} provisional; si alguien mintió, sanciónalo desde el caso.`},
        ${"/staff/torneo/" + t.id + "/casos"})`;
    } else {
      await tx`select public._close_match_cases(${m.id}::uuid, ${text})`;
    }
    for (const reg of [m.a, m.b]) {
      const [u] = await tx`select user_id from public.registrations where id = ${reg}`;
      if (u?.user_id) await tx`select public._notify(${u.user_id}::uuid, 'mesa', ${`Se resolvió tu mesa ${m.table_no}`}, ${text}, ${"/mesa/" + m.id})`;
    }
    await tx`insert into public.match_events (match_id, kind, data) values (${m.id}, 'mesa resuelta', ${tx.json({ resultado: res.outcome, como: res.how, revision: res.review })})`;
    n++;
  }
  return n;
}

/** Tarea de cada minuto: torneos por ventana que deben empezar, plazos vencidos y rondas listas. */
export async function tick(sql: Sql, now = Date.now()) {
  const report: Row = { started: 0, resolved: 0, advanced: 0, errors: [] as string[] };
  const due: Row[] = await sql`
    select id from public.tournaments where status = 'registration' and pace->>'kind' = 'ventana' and starts_at <= ${new Date(now)}`;
  for (const t of due) {
    try { await startTournament(sql, t.id, null); report.started++; } catch (e) { report.errors.push(`${t.id}: ${(e as Error).message}`); }
  }
  const running: Row[] = await sql`select id from public.tournaments where status = 'running' and pace->>'kind' = 'ventana'`;
  for (const { id } of running) {
    try {
      const n = await sql.begin(async (tx: Sql) => {
        const t = await loadTournament(tx, id, true);
        const [round] = await tx`select * from public.rounds where tournament_id = ${id} and number = ${t.current_round}`;
        if (!round) return 0;
        return (await resolveWindowRound(tx, t, round, now)) + (await resolveAnswers(tx, t, round, now));
      });
      report.resolved += n;
      const [st] = await sql`
        select t.pace, r.ends_at, (select count(*)::int from public.matches m where m.round_id = r.id and m.status <> 'confirmed') as pending
        from public.tournaments t join public.rounds r on r.tournament_id = t.id and r.number = t.current_round where t.id = ${id}`;
      // Con hora fija la siguiente ronda espera al cierre aunque todas las mesas hayan terminado (motor: canReleaseNextRound).
      if (st && E.canReleaseNextRound({ fixed: isFixed(st), allConfirmed: st.pending === 0, now, roundEndsAt: new Date(st.ends_at).getTime() })) {
        await nextRound(sql, id, null); report.advanced++;
      }
    } catch (e) {
      report.errors.push(`${id}: ${(e as Error).message}`);
    }
  }
  // En vivo y por jornadas: la siguiente ronda sale sola un minuto después de la última confirmación
  // (regla autoAdvanceDue del motor; la consulta en SQL aplica las mismas condiciones).
  const auto: Row[] = await sql`select public._auto_advance_due(${new Date(now)}) as id`;
  for (const { id } of auto) {
    try { await nextRound(sql, id, null); report.advanced++; } catch (e) { report.errors.push(`${id}: ${(e as Error).message}`); }
  }
  return report;
}

/** Cerrar la ronda antes del plazo (por ventana): solo si todas las mesas confirmaron. */
export async function closeRoundEarly(sql: Sql, tournamentId: string, actor: string) {
  return nextRound(sql, tournamentId, actor);
}
