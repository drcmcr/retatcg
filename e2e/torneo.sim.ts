// Simulación en vivo de un torneo completo en reta-pruebas, con la app, la función "core" y el cron reales.
// Configuración tipo Interprimates (comunitario, suizo Bo3 + top 4 Bo3, lista de mazos por ronda, 6 premios),
// en vivo para que las rondas salgan solas. Mide cuánto tarda cada paso y revisa las pantallas clave.
// Se lanza a mano: Actions → Simulación → Run workflow (con la URL de una vista previa).
import { expect, test, type Page } from "@playwright/test";
import { stateFile, USERS, type Who } from "./support/env";
import { admin, call, cleanup, createTournament, start, uniq, userId, waitFor } from "./support/staging";

const PLAYERS: Who[] = ["s1", "s2", "s3", "s4", "s5", "s6", "s7", "s8"];
const DECKS = Array.from({ length: 15 }, (_, i) => `Mazo Meta ${String(i + 1).padStart(2, "0")}`);

type Line = { paso: string; ok: boolean; detalle?: unknown; ms?: number };
const informe: Line[] = [];
const note = (paso: string, ok: boolean, detalle?: unknown, ms?: number) => {
  informe.push({ paso, ok, detalle, ms });
  console.log(`${ok ? "OK  " : "FALLA"} ${paso}${ms !== undefined ? ` · ${(ms / 1000).toFixed(1)} s` : ""}${detalle !== undefined ? ` · ${JSON.stringify(detalle)}` : ""}`);
};
/** Revisión de pantalla: si falla, se anota y la simulación sigue. */
async function screen(paso: string, page: Page, fn: () => Promise<void>) {
  try { await fn(); note(paso, true); } catch (e) {
    note(paso, false, (e as Error).message.split("\n")[0]);
    await page.screenshot({ path: `test-results/sim-${informe.length}.png`, fullPage: true }).catch(() => {});
  }
}

test.describe.configure({ timeout: 30 * 60_000 });

test("torneo completo en vivo", async ({ browser }, info) => {
  const db = admin();
  const ids = new Map<string, Who>();
  for (const p of PLAYERS) ids.set(await userId(p), p);
  const t0 = Date.now();

  // ───── Crear y publicar ─────
  const tag = uniq(); // las opciones de premio llevan la marca de esta corrida (la cuenta puede tener premios de corridas anteriores)
  const opt = (x: string) => `Opción ${x} ${tag}`;
  const t = await createTournament({
    name: `Sim Interprimates ${tag}`, club: "Interprimates", category: "comunitario", format: "swiss_topcut",
    swiss_rounds: 3, top_cut: 4, swiss_best_of: 3, top_best_of: 3, capacity: 8, startsInMinutes: 10,
    deck_policy: "por_ronda", restrictions: { allowedArchetypes: DECKS }, auto_advance: true, noshow_minutes: 10,
    prize_list: [
      { place: "1", kind: "dinero", detail: "$100 MXN" },
      { place: "1", kind: "fisico", detail: "Sticker de campeón" },
      { place: "1", kind: "carta", detail: "Carta ★★ que elija el campeón", choice: "libre" },
      { place: "2", kind: "dinero", detail: "$50 MXN" },
      { place: "2", kind: "carta", detail: "Carta ★★ de la colección", choice: "lista", options: [opt("A"), opt("B"), opt("C")] },
      { place: "3", kind: "dinero", detail: "$50 MXN" },
    ],
  });
  note("Torneo creado y publicado", true, { codigo: t.code });
  try {
    // ───── Inscripción, mazo y check-in ─────
    for (const p of PLAYERS) {
      await call(p, "register", { p_tournament: t.id });
      const uid = [...ids].find(([, w]) => w === p)![0];
      await call(p, "declare_deck", { p_tournament: t.id, p_round: 1, p_archetype: DECKS[PLAYERS.indexOf(p)]!, p_screenshot: `${t.id}/${uid}/r1.jpg` });
      await call(p, "checkin", { p_tournament: t.id });
    }
    note("8 jugadores inscritos, con mazo de la lista y check-in", true);

    const s1 = await (await browser.newContext({ storageState: stateFile("s1") })).newPage();
    await screen("Torneo (jugador): check-in listo, su mazo y la regla de la lista", s1, async () => {
      await s1.goto(`/torneo/${t.code}`);
      await expect(s1.getByText("Check-in listo")).toBeVisible();
      await expect(s1.getByText("Tu mazo")).toBeVisible();
      await s1.goto(`/torneo/${t.code}?pestana=info`);
      await expect(s1.getByText(/Mazo Meta 01/).first()).toBeVisible();
    });
    const org = await (await browser.newContext({ storageState: stateFile("org") })).newPage();
    await screen("Inscritos (staff): 8 con check-in y mazo por revisar", org, async () => {
      await org.goto(`/staff/torneo/${t.id}/inscritos`);
      await expect(org.getByText("Check-in listo").first()).toBeVisible();
      expect(await org.getByText("Check-in listo").count()).toBeGreaterThanOrEqual(8);
      await expect(org.getByText(/Por revisar/).first()).toBeVisible();
    });

    // ───── Empezar ─────
    const tStart = Date.now();
    await start(t.id);
    note("Empezar torneo (función core)", true, undefined, Date.now() - tStart);

    // ───── Rondas ─────
    for (let guard = 0; guard < 8; guard++) {
      const { data: tt } = await db.from("tournaments").select("status,current_round").eq("id", t.id).single();
      if (tt!.status === "finished") break;
      const n = tt!.current_round as number;
      const { data: round } = await db.from("rounds").select("id,stage,best_of").eq("tournament_id", t.id).eq("number", n).single();
      const { data: ms } = await db.from("matches").select("id,a,b,table_no").eq("round_id", round!.id).order("table_no");
      const { data: regs } = await db.from("registrations").select("id,user_id").eq("tournament_id", t.id);
      const whoOf = new Map(regs!.map((r) => [r.id as string, ids.get(r.user_id as string)!]));
      note(`Ronda ${n} (${round!.stage}, Bo${round!.best_of}): ${ms!.length} mesas`, round!.best_of === 3);

      // Mazo de la siguiente ronda.
      for (const m of ms!) for (const reg of [m.a, m.b]) {
        if (!reg) continue;
        const w = whoOf.get(reg)!;
        const uid = [...ids].find(([, x]) => x === w)![0];
        await call(w, "declare_deck", { p_tournament: t.id, p_round: n + 1, p_archetype: DECKS[(n + PLAYERS.indexOf(w)) % 15]!, p_screenshot: `${t.id}/${uid}/r${n + 1}.jpg` }).catch(() => {});
      }

      let lastConfirm = 0;
      for (const [i, m] of ms!.entries()) {
        if (!m.b) continue;
        const a = whoOf.get(m.a)!, b = whoOf.get(m.b)!;
        if (n === 1 && i === 0) {
          // Esta mesa se juega desde la app: llegar, reportar 2-1 y confirmar.
          const pa = await (await browser.newContext({ storageState: stateFile(a) })).newPage();
          const pb = await (await browser.newContext({ storageState: stateFile(b) })).newPage();
          await screen("Mesa Bo3 desde la app: llegar, reportar 2-1, confirmar", pa, async () => {
            await pa.goto(`/mesa/${m.id}`);
            await pa.getByRole("button", { name: "Estoy en la mesa" }).click();
            await expect(pa.getByText("Tú en mesa")).toBeVisible();
            await pa.getByRole("button", { name: "Reportar resultado" }).click();
            await pa.getByRole("button", { name: /2-1\s*Gané/ }).click();
            await pa.getByRole("button", { name: "Enviar 2-1" }).click();
            await expect(pa.getByText(/Esperando que .+ confirme 2-1/)).toBeVisible();
            await pb.goto(`/mesa/${m.id}`);
            await pb.getByRole("button", { name: "Confirmar", exact: true }).click();
            await expect(pb.getByRole("status").filter({ hasText: "Resultado confirmado" })).toBeVisible();
          });
          await pa.context().close(); await pb.context().close();
          const { data: mm } = await db.from("matches").select("status").eq("id", m.id).single();
          if (mm!.status !== "confirmed") {
            await call(a, "report_result", { p_match: m.id, p_mine: 2, p_theirs: 1, p_draws: 0 }).catch(() => {});
            await call(b, "confirm_result", { p_match: m.id }).catch(() => {});
          }
          lastConfirm = Date.now();
          continue;
        }
        await call(a, "table_checkin", { p_match: m.id });
        await call(b, "table_checkin", { p_match: m.id });
        // Gana el de menor número (s1 > s2 > …) para que el resultado sea predecible; a veces 2-1, a veces 2-0.
        const aWins = PLAYERS.indexOf(a) < PLAYERS.indexOf(b);
        const loser = (n + i) % 2;
        await call(a, "report_result", { p_match: m.id, p_mine: aWins ? 2 : loser, p_theirs: aWins ? loser : 2, p_draws: 0 });
        await call(b, "confirm_result", { p_match: m.id });
        lastConfirm = Date.now();
      }

      if (n === 1) {
        await screen("Panel (staff): todas confirmaron y avisa que sale sola", org, async () => {
          await org.goto(`/staff/torneo/${t.id}`);
          await expect(org.getByText("Todas las mesas confirmaron.")).toBeVisible();
          await expect(org.getByText(/Sale sola en menos de 1 minuto/)).toBeVisible();
        });
      }
      const { data: ready } = await waitFor("aviso de ronda lista", async () => {
        const { data } = await db.from("notifications").select("id").like("title", `Ronda ${n} lista%`).eq("link", `/staff/torneo/${t.id}`).limit(1);
        return !!data?.length;
      }, 30_000).then(() => db.from("notifications").select("body").like("title", `Ronda ${n} lista%`).eq("link", `/staff/torneo/${t.id}`).limit(1)).catch(() => ({ data: [] as { body: string }[] }));
      note(`Aviso 'Ronda ${n} lista' al staff`, !!ready?.length, ready?.[0]?.body);

      // Avance automático (cron cada minuto + 1 min de gracia).
      try {
        const ms2 = await waitFor(`sale sola la ronda ${n + 1} o termina`, async () => {
          const { data } = await db.from("tournaments").select("status,current_round").eq("id", t.id).single();
          return data!.status === "finished" || data!.current_round > n;
        }, 4 * 60_000);
        note(`Avance automático después de la ronda ${n}`, true, undefined, Date.now() - lastConfirm);
        void ms2;
      } catch (e) {
        note(`Avance automático después de la ronda ${n}`, false, (e as Error).message);
        throw e;
      }
    }

    // ───── Resultado ─────
    const { data: tf } = await db.from("tournaments").select("status").eq("id", t.id).single();
    note("El torneo terminó solo después de la final (en vivo)", tf!.status === "finished", tf!.status);
    const { data: res } = await db.from("results").select("placement,user_id,wins,losses,pr_delta,new_medals").eq("tournament_id", t.id).order("placement");
    note("Tabla final", res!.length === 8, res!.map((r) => `${r.placement}. ${USERS[ids.get(r.user_id)!].username} ${r.wins}-${r.losses} ${r.pr_delta >= 0 ? "+" : ""}${r.pr_delta} PR`));
    note("Comunitario con 8 cuentas: el campeón gana PR", (res![0]!.pr_delta as number) > 0, res![0]!.pr_delta);
    const champ = ids.get(res![0]!.user_id)!, second = ids.get(res![1]!.user_id)!;

    await screen("Tabla del torneo (pública) con el campeón primero", s1, async () => {
      await s1.goto(`/torneo/${t.code}?pestana=tabla`);
      await expect(s1.getByText(USERS[champ].username).first()).toBeVisible();
    });

    // ───── Premios ─────
    const { data: awards } = await db.from("prize_awards").select("id,placement,detail,choice_mode").eq("tournament_id", t.id).order("placement");
    note("6 entregas de premio creadas al terminar", awards!.length === 6, awards!.map((a) => `${a.placement}: ${a.detail}`));
    await screen("Entrega de premios (staff): ve a cada ganador con su ID de amigo", org, async () => {
      await org.goto(`/staff/torneo/${t.id}/premios`);
      await expect(org.getByText("$100 MXN").first()).toBeVisible();
      await expect(org.getByText(USERS[champ].friend).first()).toBeVisible();
    });
    const p2 = await (await browser.newContext({ storageState: stateFile(second) })).newPage();
    p2.on("dialog", (d) => void d.accept()); // "¿Eliges …? Ya no se puede cambiar."
    await screen("Mis premios (2.º lugar): elige de la lista desde la app", p2, async () => {
      await p2.goto("/premios");
      // Solo la tarjeta de este torneo: la cuenta puede tener premios pendientes de corridas anteriores.
      const card = p2.locator("section").filter({ has: p2.getByRole("radio", { name: opt("B") }) });
      await card.getByRole("radio", { name: opt("B") }).click();
      await card.getByRole("button", { name: "Elegir este premio" }).click();
      await expect(p2.getByRole("status").filter({ hasText: "Le avisamos al organizador" })).toBeVisible();
    });
    const { data: chosen } = await db.from("prize_awards").select("choice").eq("tournament_id", t.id).eq("choice_mode", "lista").single();
    note("La elección quedó guardada", chosen?.choice === opt("B"), chosen?.choice);
    const libre = awards!.find((a) => a.choice_mode === "libre")!;
    await call(champ, "choose_prize", { p_award: libre.id, p_choice: "Carta Legendaria ★★" });
    await call("org", "prize_step", { p_award: libre.id, p_step: "enviado" });
    await call("org", "prize_step", { p_award: libre.id, p_step: "entregado" });
    await call(champ, "confirm_prize", { p_award: libre.id, p_ok: true });
    note("Entrega completa de una carta (elegir, solicitud, entregado, recibido)", true);

    // ───── Avisos ─────
    const { data: notes } = await db.from("notifications").select("user_id,kind").like("link", `%${t.id}%`);
    const { data: mesaNotes } = await db.from("notifications").select("user_id").like("title", "Ronda %: Mesa%").gte("created_at", new Date(t0).toISOString());
    note("Avisos del torneo (con enlace al torneo)", true, { total: notes!.length, mesas: mesaNotes!.length });
    const { data: outbox } = await db.from("email_outbox").select("kind,status").gte("created_at", new Date(t0).toISOString());
    note("Correos encolados durante la simulación", true, outbox);
    note("Duración total", true, undefined, Date.now() - t0);
  } finally {
    await cleanup(t.id);
    await info.attach("informe.json", { body: JSON.stringify(informe, null, 2), contentType: "application/json" });
  }
  expect(informe.filter((x) => !x.ok), JSON.stringify(informe.filter((x) => !x.ok), null, 2)).toEqual([]);
});
