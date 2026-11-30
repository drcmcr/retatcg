// Flujo 1: un jugador abre el torneo, acepta las reglas y se inscribe.
import { expect, test } from "@playwright/test";
import { stateFile } from "./support/env";
import { cleanup, createTournament, uniq } from "./support/staging";

let t: { id: string; code: string };

test.beforeAll(async () => { t = await createTournament({ name: `E2E Inscripcion ${uniq()}` }); });
test.afterAll(async () => { if (t) await cleanup(t.id); });

test.use({ storageState: stateFile("p3") });

test("inscribirse a un torneo", async ({ page }) => {
  await page.goto(`/torneo/${t.code}`);
  await page.getByRole("button", { name: "Inscribirme" }).click();

  const sheet = page.getByRole("dialog", { name: "Confirma tu inscripción" });
  await expect(sheet).toBeVisible();
  const confirm = sheet.getByRole("button", { name: "Confirmar inscripción" });
  await expect(confirm).toBeDisabled();
  await sheet.getByText("Leí y acepto las reglas del torneo.").click();
  await confirm.click();

  await expect(page.getByRole("status").filter({ hasText: "Estás inscrito" })).toBeVisible();
  await page.reload();
  await expect(page.getByText("Estás inscrito")).toBeVisible();
  await expect(page.getByRole("button", { name: "Ya no puedo ir" })).toBeVisible();
});
