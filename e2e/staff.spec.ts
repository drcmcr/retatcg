// Flujo 3: el Panel de staff muestra las mesas pendientes, se activa al confirmar y cierra el torneo.
import { expect, test } from "@playwright/test";
import { stateFile } from "./support/env";
import { addGuest, checkin, cleanup, confirmResult, createTournament, register, reportResult, start, tableOf, uniq } from "./support/staging";

let t: { id: string; code: string };
let mesa: string;

test.beforeAll(async () => {
  t = await createTournament({ name: `E2E Panel ${uniq()}`, startsInMinutes: 10 });
  for (const p of ["p1", "p2"] as const) { await register(p, t.id); await checkin(p, t.id); }
  await addGuest(t.id, "Invitado Prueba"); // 3 jugadores: una mesa y un bye
  await start(t.id);
  mesa = await tableOf("p1", t.id);
});
test.afterAll(async () => { if (t) await cleanup(t.id); });

test.use({ storageState: stateFile("org") });

test("panel de staff: mesas pendientes, siguiente ronda y cierre", async ({ page }) => {
  await page.goto(`/staff/torneo/${t.id}`);
  await expect(page.getByText("Faltan 1 mesas")).toBeVisible();
  const finish = page.getByRole("button", { name: "Terminar torneo" });
  await expect(finish).toBeDisabled();

  // Los jugadores reportan y confirman desde su mesa (aquí por la API, el flujo de la mesa tiene su propia prueba).
  await reportResult("p1", mesa, 1, 0);
  await confirmResult("p2", mesa);

  await page.reload();
  await expect(page.getByText("Todas las mesas confirmaron.")).toBeVisible();
  await expect(finish).toBeEnabled();
  await finish.click();
  await expect(page.getByText("El torneo terminó.")).toBeVisible();
  await expect(page.getByRole("link", { name: "Entrega de premios" })).toBeVisible();
});
