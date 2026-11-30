// Flujo 2: en la mesa, un jugador marca que llegó y reporta; su rival confirma el resultado.
import { expect, test } from "@playwright/test";
import { stateFile } from "./support/env";
import { checkin, cleanup, createTournament, register, start, tableOf, uniq } from "./support/staging";

let t: { id: string; code: string };
let mesa: string;

test.beforeAll(async () => {
  // Empieza en 10 minutos: el check-in (30 min antes) ya está abierto.
  t = await createTournament({ name: `E2E Mesa ${uniq()}`, startsInMinutes: 10 });
  for (const p of ["p1", "p2"] as const) { await register(p, t.id); await checkin(p, t.id); }
  await start(t.id);
  mesa = await tableOf("p1", t.id);
});
test.afterAll(async () => { if (t) await cleanup(t.id); });

test("mesa: llegar, reportar y confirmar", async ({ browser }) => {
  const uno = await browser.newContext({ storageState: stateFile("p1") });
  const a = await uno.newPage();
  await a.goto(`/mesa/${mesa}`);
  await a.getByRole("button", { name: "Estoy en la mesa" }).click();
  await expect(a.getByText("Tú en mesa")).toBeVisible();

  await a.getByRole("button", { name: "Reportar resultado" }).click();
  await a.getByRole("button", { name: /1-0\s*Gané/ }).click();
  await a.getByRole("button", { name: "Enviar 1-0" }).click();
  await expect(a.getByText(/Esperando que .+ confirme 1-0/)).toBeVisible();

  const dos = await browser.newContext({ storageState: stateFile("p2") });
  const b = await dos.newPage();
  await b.goto(`/mesa/${mesa}`);
  await expect(b.getByText("0-1").first()).toBeVisible();
  await b.getByRole("button", { name: "Confirmar", exact: true }).click();
  await expect(b.getByRole("status").filter({ hasText: "Resultado confirmado" })).toBeVisible();

  // Ya no se puede volver a reportar: la mesa quedó confirmada para los dos.
  await a.reload();
  await expect(a.getByRole("button", { name: "Reportar resultado" })).toHaveCount(0);
  await uno.close();
  await dos.close();
});
