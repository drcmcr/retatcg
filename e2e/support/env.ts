import { join } from "node:path";

// Configuración de las pruebas de navegador. Corren SOLO contra el entorno de pruebas (reta-pruebas).
export const PROD_REF = "pijoxhnpmlgieqrcgqhb";

export const SUPABASE_URL = process.env.E2E_SUPABASE_URL ?? "https://dymzkzsayoqwxljzccpz.supabase.co";
// La llave publicable es pública (va en el navegador); la secreta solo llega por variable de entorno.
export const SUPABASE_KEY = process.env.E2E_SUPABASE_PUBLISHABLE_KEY ?? "sb_publishable_NB2_47RMWcBF_q3csncu7g_zmgyXM8C";
export const SECRET_KEY = process.env.E2E_SUPABASE_SECRET_KEY ?? "";
// Vercel a veces manda la URL sin protocolo.
const rawBase = process.env.E2E_BASE_URL || "http://localhost:3000";
export const BASE_URL = /^https?:\/\//.test(rawBase) ? rawBase : `https://${rawBase}`;
export const BYPASS = process.env.VERCEL_AUTOMATION_BYPASS_SECRET ?? "";

export const AUTH_DIR = join(__dirname, "..", ".auth") + "/";

/** Nunca contra producción: se detiene antes de tocar nada. */
export function assertStaging() {
  if (SUPABASE_URL.includes(PROD_REF)) throw new Error("Las pruebas e2e no corren contra producción.");
  if (!SECRET_KEY) throw new Error("Falta E2E_SUPABASE_SECRET_KEY (llave secreta del proyecto de pruebas).");
}

export const USERS = {
  org: { email: "e2e-org@retatcg.test", username: "e2e_org", pocket: "E2E Org", friend: "1000000000000001", organizer: true },
  p1: { email: "e2e-p1@retatcg.test", username: "e2e_p1", pocket: "E2E Uno", friend: "1000000000000002", organizer: false },
  p2: { email: "e2e-p2@retatcg.test", username: "e2e_p2", pocket: "E2E Dos", friend: "1000000000000003", organizer: false },
  p3: { email: "e2e-p3@retatcg.test", username: "e2e_p3", pocket: "E2E Tres", friend: "1000000000000004", organizer: false },
  // Jugadores extra para la simulación de un torneo completo (torneo.sim.ts).
  s1: { email: "e2e-s1@retatcg.test", username: "e2e_s1", pocket: "Sim Uno", friend: "1000000000000011", organizer: false },
  s2: { email: "e2e-s2@retatcg.test", username: "e2e_s2", pocket: "Sim Dos", friend: "1000000000000012", organizer: false },
  s3: { email: "e2e-s3@retatcg.test", username: "e2e_s3", pocket: "Sim Tres", friend: "1000000000000013", organizer: false },
  s4: { email: "e2e-s4@retatcg.test", username: "e2e_s4", pocket: "Sim Cuatro", friend: "1000000000000014", organizer: false },
  s5: { email: "e2e-s5@retatcg.test", username: "e2e_s5", pocket: "Sim Cinco", friend: "1000000000000015", organizer: false },
  s6: { email: "e2e-s6@retatcg.test", username: "e2e_s6", pocket: "Sim Seis", friend: "1000000000000016", organizer: false },
  s7: { email: "e2e-s7@retatcg.test", username: "e2e_s7", pocket: "Sim Siete", friend: "1000000000000017", organizer: false },
  s8: { email: "e2e-s8@retatcg.test", username: "e2e_s8", pocket: "Sim Ocho", friend: "1000000000000018", organizer: false },
} as const;

export type Who = keyof typeof USERS;
export const stateFile = (who: Who) => `${AUTH_DIR}${who}.json`;
