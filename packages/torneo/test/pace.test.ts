import { describe, expect, it } from "vitest";
import { WINDOW, canReleaseNextRound, fixedRoundDeadline, resolveUnplayed,
  bracketFeed,
  canCloseEarly,
  computeStandings,
  estimateWindowDays,
  firstCommonSlot,
  pairSwissRound,
  resolveAtDeadline,
  roundDeadline,
  validateSessions,
} from "../src";
import type { MatchRecord, UnplayedAnswer, WindowActivity } from "../src";

const H = 3_600_000;
const idle: WindowActivity = { markedAvailability: false, proposedOrAccepted: false, checkedInAtAgreedTime: false };
const marked: WindowActivity = { ...idle, markedAvailability: true };
const arrived: WindowActivity = { ...idle, proposedOrAccepted: true, checkedInAtAgreedTime: true };

describe("ritmo por ventana", () => {
  it("calcula el cierre con extensión y la limita a 24 h", () => {
    expect(roundDeadline(0, 24)).toBe(24 * H);
    expect(roundDeadline(0, 24, 6)).toBe(30 * H);
    expect(() => roundDeadline(0, 24, 25)).toThrow();
  });

  it("propone el primer bloque en común dentro del plazo", () => {
    const a = [5 * H, 9 * H, 20 * H, 23 * H];
    const b = [23 * H, 9 * H, 20 * H];
    expect(firstCommonSlot(a, b, 6 * H, 24 * H)).toBe(9 * H);
    expect(firstCommonSlot(a, b, 21 * H, 24 * H)).toBe(23 * H);
    expect(firstCommonSlot(a, b, 21 * H, 23.5 * H)).toBeNull(); // el bloque no cabe antes del cierre
  });

  it("resuelve las mesas al vencer el plazo", () => {
    const base = { confirmed: false, disputeOpen: false, agreedTimeSet: false };
    expect(resolveAtDeadline({ ...base, confirmed: true, a: idle, b: idle })).toBe("reportado");
    expect(resolveAtDeadline({ ...base, a: marked, b: idle })).toBe("victoria_a");
    expect(resolveAtDeadline({ ...base, a: idle, b: marked })).toBe("victoria_b");
    expect(resolveAtDeadline({ ...base, a: idle, b: idle })).toBe("derrota_doble");
    expect(resolveAtDeadline({ ...base, a: marked, b: marked })).toBe("juez");
    expect(resolveAtDeadline({ ...base, disputeOpen: true, confirmed: true, a: marked, b: marked })).toBe("juez");
  });

  it("un reporte sin confirmar al cierre vale (aunque nadie haya marcado actividad)", () => {
    const base = { confirmed: false, disputeOpen: false, agreedTimeSet: false };
    expect(resolveAtDeadline({ ...base, reported: true, a: idle, b: idle })).toBe("reportado");
    expect(resolveAtDeadline({ ...base, reported: true, agreedTimeSet: true, a: idle, b: idle })).toBe("reportado");
    expect(resolveAtDeadline({ ...base, reported: true, disputeOpen: true, a: idle, b: idle })).toBe("juez");
  });

  it("con hora acordada solo cuenta haber llegado", () => {
    const accepted: WindowActivity = { markedAvailability: true, proposedOrAccepted: true, checkedInAtAgreedTime: false };
    expect(resolveAtDeadline({ confirmed: false, disputeOpen: false, agreedTimeSet: true, a: arrived, b: accepted })).toBe("victoria_a");
  });

  it("cierra antes solo si todas las mesas están confirmadas", () => {
    expect(canCloseEarly(["confirmada", "confirmada"])).toBe(true);
    expect(canCloseEarly(["confirmada", "por_confirmar"])).toBe(false);
    expect(canCloseEarly([])).toBe(false);
  });

  it("estima la duración de un torneo de 26 jugadores con rondas de 24 h", () => {
    expect(estimateWindowDays({ swissRounds: 5, topCut: 4, windowHours: 24 })).toBe(7);
  });

  it("la llave avanza mesa por mesa", () => {
    expect(bracketFeed(1)).toEqual({ table: 1, side: "a" });
    expect(bracketFeed(2)).toEqual({ table: 1, side: "b" });
    expect(bracketFeed(7)).toEqual({ table: 4, side: "a" });
  });
});

describe("derrota doble", () => {
  const players = ["a", "b", "c", "d"].map((id) => ({ id }));
  const matches: MatchRecord[] = [
    { round: 1, a: "a", b: "b", gamesA: 0, gamesB: 0, gameDraws: 0, doubleLoss: true },
    { round: 1, a: "c", b: "d", gamesA: 2, gamesB: 0, gameDraws: 0 },
  ];

  it("cuenta como derrota para los dos y sin puntos", () => {
    const s = computeStandings(players, matches);
    const row = (id: string) => s.find((r) => r.playerId === id)!;
    expect(row("a")).toMatchObject({ wins: 0, losses: 1, draws: 0, matchPoints: 0 });
    expect(row("b")).toMatchObject({ wins: 0, losses: 1, draws: 0, matchPoints: 0 });
    expect(row("c").rank).toBe(1);
  });

  it("el suizo no les suma puntos ni repite el cruce", () => {
    const { pairings } = pairSwissRound({ players, matches, seed: "r2" });
    const ab = pairings.some((p) => (p.a === "a" && p.b === "b") || (p.a === "b" && p.b === "a"));
    expect(ab).toBe(false);
  });
});

describe("ritmo por jornadas", () => {
  it("acepta un calendario válido", () => {
    expect(validateSessions([{ startsAt: 1, rounds: [1, 2, 3] }, { startsAt: 2, rounds: [4, 5] }], 5)).toEqual([]);
  });
  it("detecta rondas faltantes, repetidas y fuera de orden", () => {
    const errs = validateSessions([{ startsAt: 2, rounds: [3, 4] }, { startsAt: 1, rounds: [1, 4] }], 5);
    expect(errs.join(" ")).toMatch(/empieza antes/);
    expect(errs.join(" ")).toMatch(/ronda 2 no está/);
    expect(errs.join(" ")).toMatch(/ronda 4 está en más/);
  });
});

import { completeSessions } from "../src";
describe("completar jornadas", () => {
  const s = [{ startsAt: 1, rounds: [1, 2] }, { startsAt: 2, rounds: [3, 4] }];
  it("las rondas del top cut que faltan van a la última jornada", () => {
    const c = completeSessions(s, 7);
    expect(c.map((x) => x.rounds)).toEqual([[1, 2], [3, 4, 5, 6, 7]]);
    expect(validateSessions(c, 7)).toEqual([]);
  });
  it("no inventa rondas que faltan en medio: esas las marca la revisión", () => {
    const c = completeSessions([{ startsAt: 1, rounds: [1] }, { startsAt: 2, rounds: [3] }], 4);
    expect(c.map((x) => x.rounds)).toEqual([[1], [3, 4]]);
    expect(validateSessions(c, 4)).toContain("La ronda 2 no está en ninguna jornada.");
  });
  it("si ya están todas, no cambia nada", () => {
    expect(completeSessions(s, 4).map((x) => x.rounds)).toEqual([[1, 2], [3, 4]]);
  });
});

describe("avisos por ventana", () => {
  it("el aviso de plazo llega con tiempo para jugar y antes del cierre", () => {
    expect(WINDOW.deadlineReminderHours).toBeGreaterThan(1);
    expect(WINDOW.deadlineReminderHours).toBeLessThan(WINDOW.defaultHours / 2);
  });
});

describe("ronda diaria a hora fija", () => {
  const start = Date.UTC(2026, 11, 12, 0, 0); // vie 11 dic, 18:00 en CDMX
  const H = 3_600_000;
  it("cada ronda cierra a la hora de inicio del día siguiente", () => {
    expect(fixedRoundDeadline(start, 24, start)).toBe(start + 24 * H);
    expect(fixedRoundDeadline(start, 24, start + 24 * H)).toBe(start + 48 * H);
  });
  it("si sale tarde por mesas sin resultado, cierra igual a la hora fija (con al menos 12 h)", () => {
    expect(fixedRoundDeadline(start, 24, start + 25 * H)).toBe(start + 48 * H); // sale a las 19:00: 23 h
    expect(fixedRoundDeadline(start, 24, start + 37 * H)).toBe(start + 72 * H); // quedarían 11 h: se recorre un día
  });
  it("nada se adelanta: la siguiente ronda sale solo al cierre", () => {
    expect(canReleaseNextRound({ fixed: true, allConfirmed: true, now: start + 5 * H, roundEndsAt: start + 24 * H })).toBe(false);
    expect(canReleaseNextRound({ fixed: true, allConfirmed: true, now: start + 24 * H, roundEndsAt: start + 24 * H })).toBe(true);
    expect(canReleaseNextRound({ fixed: true, allConfirmed: false, now: start + 30 * H, roundEndsAt: start + 24 * H })).toBe(false);
    expect(canReleaseNextRound({ fixed: false, allConfirmed: true, now: start + 5 * H, roundEndsAt: start + 24 * H })).toBe(true);
  });
});

describe("mesa sin resultado al cierre", () => {
  const swiss = (a: UnplayedAnswer | null, b: UnplayedAnswer | null) => resolveUnplayed({ stage: "swiss", a, b, betterSeed: "b" });
  const top = (a: UnplayedAnswer | null, b: UnplayedAnswer | null) => resolveUnplayed({ stage: "top", a, b, betterSeed: "b" });
  it("si coinciden, vale lo que dicen", () => {
    expect(swiss("gane", "perdi")).toEqual({ outcome: "a", review: false, how: "acuerdo" });
    expect(swiss("perdi", "gane")).toEqual({ outcome: "b", review: false, how: "acuerdo" });
  });
  it("si responde solo uno, cuenta lo que dijo", () => {
    expect(swiss("gane", null).outcome).toBe("a");
    expect(swiss(null, "perdi").outcome).toBe("a");
  });
  it("si nadie dice quién ganó: empate en suizo, mejor sembrado en top", () => {
    expect(swiss(null, null)).toEqual({ outcome: "empate", review: false, how: "sin_respuesta" });
    expect(swiss("no_jugamos", "no_jugamos").outcome).toBe("empate");
    expect(top(null, null).outcome).toBe("b");
    expect(top("no_jugamos", null).outcome).toBe("b");
  });
  it("si se contradicen: provisional y revisión del juez", () => {
    expect(swiss("gane", "gane")).toEqual({ outcome: "empate", review: true, how: "contradiccion" });
    expect(swiss("gane", "no_jugamos")).toEqual({ outcome: "empate", review: true, how: "contradiccion" });
    expect(top("gane", "gane")).toEqual({ outcome: "b", review: true, how: "contradiccion" });
  });
});
