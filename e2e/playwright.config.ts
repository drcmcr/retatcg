import { defineConfig, devices } from "@playwright/test";
import { BASE_URL, BYPASS } from "./support/env";

// Pruebas de navegador de los flujos clave. Corren contra una vista previa de Vercel conectada a reta-pruebas.
export default defineConfig({
  testDir: ".",
  testMatch: "*.spec.ts",
  globalSetup: "./global-setup.ts",
  timeout: 60_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["github"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: BASE_URL,
    locale: "es-MX",
    timezoneId: "America/Mexico_City",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    // Vistas previas protegidas de Vercel: pasa con el secreto de automatización.
    extraHTTPHeaders: BYPASS ? { "x-vercel-protection-bypass": BYPASS, "x-vercel-set-bypass-cookie": "true" } : {},
  },
  projects: [{ name: "movil", use: { ...devices["Pixel 7"] } }],
});
