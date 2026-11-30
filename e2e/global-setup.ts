// Prepara las cuentas de prueba en reta-pruebas y guarda una sesión del navegador para cada una.
import { mkdirSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { assertStaging, AUTH_DIR, SUPABASE_KEY, SUPABASE_URL, USERS, stateFile, type Who } from "./support/env";
import { admin, sessionCookies } from "./support/staging";

export default async function globalSetup() {
  assertStaging();
  mkdirSync(AUTH_DIR, { recursive: true });
  const db = admin();
  const passwords = {} as Record<Who, string>;

  const { data: list, error: listErr } = await db.auth.admin.listUsers({ perPage: 1000 });
  if (listErr) throw new Error(`No se pudo leer Auth: ${listErr.message}`);

  for (const who of Object.keys(USERS) as Who[]) {
    const u = USERS[who];
    // Contraseña nueva en cada corrida: no vive en el repositorio ni se reutiliza.
    const password = randomBytes(18).toString("base64url");
    passwords[who] = password;
    const existing = list.users.find((x) => x.email === u.email);
    const { data, error } = existing
      ? await db.auth.admin.updateUserById(existing.id, { password, email_confirm: true })
      : await db.auth.admin.createUser({ email: u.email, password, email_confirm: true });
    if (error) throw new Error(`Cuenta ${who}: ${error.message}`);
    const id = data.user!.id;

    // Perfil como lo crea la bienvenida (mayor de edad, ID de amigo y nombre en Pocket).
    const { data: profile } = await db.from("profiles").select("id").eq("id", id).maybeSingle();
    if (!profile) {
      const c = createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: false } });
      await c.auth.signInWithPassword({ email: u.email, password });
      const { error: e } = await c.rpc("complete_onboarding", {
        p_username: u.username, p_birthdate: "1995-05-05", p_pocket_name: u.pocket, p_friend_id: u.friend, p_timezone: "America/Mexico_City",
      });
      if (e) throw new Error(`Perfil ${who}: ${e.message}`);
    }
    if (u.organizer) {
      const { error: e } = await db.from("platform_roles").upsert({ user_id: id, role: "organizer" }, { onConflict: "user_id,role", ignoreDuplicates: true });
      if (e) throw new Error(`Rol de organizador: ${e.message}`);
    }
    // Sin sanciones de corridas anteriores (faltas sin check-in en torneos de prueba).
    await db.from("sanctions").delete().eq("user_id", id);

    writeFileSync(stateFile(who), JSON.stringify({ cookies: await sessionCookies(u.email, password), origins: [] }));
  }
  writeFileSync(`${AUTH_DIR}passwords.json`, JSON.stringify(passwords));
}
