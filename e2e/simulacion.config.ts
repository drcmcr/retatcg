import { defineConfig, devices } from "@playwright/test";
import base from "./playwright.config";

// Simulación de un torneo completo en vivo (torneo.sim.ts). Solo se corre a mano.
export default defineConfig({
  ...base,
  testMatch: "*.sim.ts",
  retries: 0,
  timeout: 30 * 60_000,
  reporter: [["list"], ["html", { open: "never" }]],
  projects: [{ name: "movil", use: { ...devices["Pixel 7"] } }],
});
