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
} as const;

export type Who = keyof typeof USERS;
export const stateFile = (who: Who) => `${AUTH_DIR}${who}.json`;
