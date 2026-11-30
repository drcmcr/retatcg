// Flujo 4: crear un torneo por pasos y publicarlo.
import { expect, test } from "@playwright/test";
import { stateFile } from "./support/env";
import { cleanup, uniq } from "./support/staging";

// PNG de 8×8 lima, generado en memoria.
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAEUlEQVR4nGNY9Z8RK2IYWhIAx29qgdEKTYAAAAAASUVORK5CYII=", "base64");

let created: string | null = null;
test.afterAll(async () => { if (created) await cleanup(created); });

test.use({ storageState: stateFile("org") });

test("crear torneo por pasos y publicarlo", async ({ page }) => {
  const name = `E2E Crear ${uniq()}`;
  await page.goto("/staff/crear");
  await expect(page.getByText("Paso 1 de 6")).toBeVisible();

  // Sin nombre no avanza: el paso lo dice.
  await page.getByRole("button", { name: "Siguiente" }).click();
  await expect(page.getByText("Ponle nombre al torneo")).toBeVisible();

  await page.getByLabel("Nombre del torneo").fill(name);
  for (let paso = 2; paso <= 5; paso++) {
    await page.getByRole("button", { name: "Siguiente" }).click();
    await expect(page.getByText(`Paso ${paso} de 6`)).toBeVisible();
  }
  // Premio con foto: se sube al almacenamiento privado y se ve la miniatura.
  await page.getByRole("button", { name: "Agregar premio" }).click();
  await page.getByLabel("Qué se lleva").fill("Una carta a elegir");
  await page.locator('input[type="file"]').first().setInputFiles({ name: "premio.png", mimeType: "image/png", buffer: PNG });
  const thumb = page.getByRole("link", { name: /Ver foto 1 de premio 1/ });
  await expect(thumb).toBeVisible({ timeout: 20_000 });
  await page.getByRole("button", { name: "Revisar" }).click();
  await expect(page.getByText("Paso 6 de 6")).toBeVisible();
  await page.getByRole("button", { name: "Publicar torneo" }).click();
  await page.waitForURL(/\/staff\/torneo\/[0-9a-f-]{36}/);
  created = page.url().match(/torneo\/([0-9a-f-]{36})/)![1]!;
  await expect(page.getByText(name).first()).toBeVisible();
  // Al editar, la foto guardada sigue ahí (enlace firmado del almacenamiento).
  await page.goto(`/staff/torneo/${created}/editar`);
  await page.getByText("Inscripción y premios").first().click();
  await expect(page.getByRole("link", { name: /Ver foto 1 de premio 1/ })).toBeVisible();
});
