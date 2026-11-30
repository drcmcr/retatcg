// Ayudantes de datos para las pruebas: cuentas de prueba, torneos de prueba y sesiones del navegador.
// Todo pasa por las mismas funciones (RPC) que usa la app, con la sesión de cada usuario de prueba.
import { readFileSync } from "node:fs";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { createServerClient } from "@supabase/ssr";
import { AUTH_DIR, BASE_URL, SECRET_KEY, SUPABASE_KEY, SUPABASE_URL, USERS, type Who } from "./env";

export const admin = () => createClient(SUPABASE_URL, SECRET_KEY, { auth: { persistSession: false, autoRefreshToken: false } });

const passwords = (): Record<Who, string> => JSON.parse(readFileSync(`${AUTH_DIR}passwords.json`, "utf8"));

const clients = new Map<Who, SupabaseClient>();

/** Cliente con la sesión del usuario de prueba (RLS aplica como en la app). */
export async function as(who: Who): Promise<SupabaseClient> {
  const cached = clients.get(who);
  if (cached) return cached;
  const c = createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const { error } = await c.auth.signInWithPassword({ email: USERS[who].email, password: passwords()[who] });
  if (error) throw new Error(`No se pudo entrar como ${who}: ${error.message}`);
  clients.set(who, c);
  return c;
}

async function rpc<T = unknown>(who: Who, fn: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await (await as(who)).rpc(fn, args);
  if (error) throw new Error(`${fn} (${who}): ${error.message}`);
  return data as T;
}

/** Cookies de sesión exactamente como las escribe @supabase/ssr en la app. */
export async function sessionCookies(email: string, password: string) {
  const jar: { name: string; value: string; options: Record<string, unknown> }[] = [];
  const c = createServerClient(SUPABASE_URL, SUPABASE_KEY, {
    cookies: { getAll: () => jar.map(({ name, value }) => ({ name, value })), setAll: (list) => { jar.splice(0, jar.length, ...list); } },
  });
  const { error } = await c.auth.signInWithPassword({ email, password });
  if (error) throw new Error(`No se pudo entrar como ${email}: ${error.message}`);
  const url = new URL(BASE_URL);
  return jar.map(({ name, value }) => ({
    name, value, domain: url.hostname, path: "/", expires: Math.floor(Date.now() / 1000) + 3600,
    httpOnly: false, secure: url.protocol === "https:", sameSite: "Lax" as const,
  }));
}

type TournamentInput = Record<string, unknown> & { name: string };

/** Torneo casual de prueba ya publicado (inscripción abierta). */
export async function createTournament(p: TournamentInput & { startsInMinutes?: number }): Promise<{ id: string; code: string }> {
  const { startsInMinutes = 24 * 60, ...rest } = p;
  const id = await rpc<string>("org", "create_tournament", {
    p: {
      category: "casual", format: "swiss", swiss_rounds: 1, pace: { kind: "en_vivo" }, deck_policy: "libre",
      capacity: 8, checkin_minutes: 30, auto_advance: false, ...rest,
      starts_at: new Date(Date.now() + startsInMinutes * 60_000).toISOString(),
    },
  });
  await rpc("org", "publish_tournament", { p_id: id });
  const { data } = await (await as("org")).from("tournaments").select("code").eq("id", id).single();
  return { id, code: data!.code as string };
}

export const register = (who: Who, tournament: string) => rpc(who, "register", { p_tournament: tournament });
export const checkin = (who: Who, tournament: string) => rpc(who, "checkin", { p_tournament: tournament });
export const addGuest = (tournament: string, name: string) => rpc("org", "add_guest", { p_tournament: tournament, p_name: name });

/** Empieza el torneo con la función "core", como el botón del Panel. */
export async function start(tournament: string) {
  const c = await as("org");
  const { data: s } = await c.auth.getSession();
  const res = await fetch(`${SUPABASE_URL}/functions/v1/core`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${s.session!.access_token}`, apikey: SUPABASE_KEY },
    body: JSON.stringify({ action: "start", tournamentId: tournament }),
  });
  const body = await res.json();
  if (!res.ok) throw new Error(`No empezó el torneo: ${body.error ?? res.status}`);
}

/** La mesa (no bye) de la ronda actual donde juega el usuario. */
export async function tableOf(who: Who, tournament: string): Promise<string> {
  const db = admin();
  const { data: u } = await db.from("profiles").select("id").eq("username", USERS[who].username).single();
  const { data: reg } = await db.from("registrations").select("id").eq("tournament_id", tournament).eq("user_id", u!.id).single();
  const { data: m } = await db.from("matches").select("id").eq("tournament_id", tournament).not("b", "is", null)
    .or(`a.eq.${reg!.id},b.eq.${reg!.id}`).order("created_at", { ascending: false }).limit(1).single();
  return m!.id as string;
}

export const reportResult = (who: Who, match: string, mine: number, theirs: number) =>
  rpc(who, "report_result", { p_match: match, p_mine: mine, p_theirs: theirs, p_draws: 0 });
export const confirmResult = (who: Who, match: string) => rpc(who, "confirm_result", { p_match: match });

/** Cancela el torneo de prueba al terminar (si sigue abierto). */
export async function cleanup(tournament: string) {
  const { data } = await (await as("org")).from("tournaments").select("status").eq("id", tournament).single();
  if (data && !["finished", "cancelled"].includes(data.status)) await rpc("org", "cancel_tournament", { p_id: tournament });
}

/** Sufijo corto solo con letras (el filtro de nombres rechaza series de números que parecen teléfonos). */
/** ID de la cuenta de prueba. */
export async function userId(who: Who): Promise<string> {
  const { data } = await (await as(who)).auth.getUser();
  return data.user!.id;
}

/** Llama una función de la base como el usuario (para la simulación). */
export const call = rpc;

/** Espera a que algo pase (sondeo cada 5 s). Devuelve los ms que tardó o lanza al agotar el tiempo. */
export async function waitFor(what: string, cond: () => Promise<boolean>, timeoutMs: number): Promise<number> {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    if (await cond()) return Date.now() - t0;
    await new Promise((r) => setTimeout(r, 5000));
  }
  throw new Error(`No pasó a tiempo (${Math.round(timeoutMs / 1000)} s): ${what}`);
}

export const uniq = () => Array.from({ length: 5 }, () => "bcdfghjkmnqrstvwxz"[Math.floor(Math.random() * 18)]).join("");
