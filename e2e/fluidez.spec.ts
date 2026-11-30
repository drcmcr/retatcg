// Flujo 5: las animaciones no traban un teléfono barato. Corre el laboratorio con el procesador
// 6 veces más lento, repite cada animación y cuenta los cuadros que tardan más de 50 ms (un tirón visible).
import { expect, test } from "@playwright/test";

for (const [nivel, etiqueta] of [["full", "Completo"], ["lite", "Ligero"]] as const) {
  test(`fluidez con el procesador lento: nivel ${nivel}`, async ({ page, context }) => {
    await page.goto("/laboratorio");
    await page.getByRole("radio", { name: etiqueta }).click();
    expect(await page.evaluate(() => document.documentElement.dataset.motion)).toBe(nivel);
    const cdp = await context.newCDPSession(page);
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: 6 });
    const r = await page.evaluate(async () => {
      const deltas: number[] = [];
      let last = performance.now();
      let run = true;
      const tick = (t: number) => { deltas.push(t - last); last = t; if (run) requestAnimationFrame(tick); };
      requestAnimationFrame(tick);
      const replay = [...document.querySelectorAll<HTMLButtonElement>("section button")].filter((b) => /Repetir|Ganas una mesa|Otra mesa/.test(b.textContent ?? ""));
      for (const b of replay) { b.scrollIntoView({ block: "center" }); b.click(); await new Promise((ok) => setTimeout(ok, 800)); }
      run = false;
      const sorted = [...deltas].sort((a, b) => a - b);
      return { frames: deltas.length, slow: deltas.filter((d) => d > 50).length, p95: sorted[Math.floor(sorted.length * 0.95)]! };
    });
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 });
    test.info().annotations.push({ type: "cuadros", description: JSON.stringify(r) });
    expect(r.frames).toBeGreaterThan(100);
    // El 95 % de los cuadros a tiempo (menos de 34 ms) y solo tirones sueltos: el toque que reinicia cada demo
    // y el desplazamiento entre demos, no una animación trabada.
    expect(r.p95).toBeLessThan(34);
    expect(r.slow).toBeLessThanOrEqual(6);
  });
}

test.describe("reducir movimiento", () => {
  test.use({ reducedMotion: "reduce" });
  test("nada se anima", async ({ page }) => {
    await page.goto("/laboratorio");
    expect(await page.evaluate(() => document.documentElement.dataset.motion)).toBe("off");
    await page.getByRole("button", { name: "Repetir todo" }).click();
    const running = await page.evaluate(() => document.getAnimations().filter((a) => a.playState === "running").length);
    expect(running).toBe(0);
  });
});
