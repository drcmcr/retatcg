import { describe, expect, it } from "vitest";
import { canClaimNoShow, checkedInOnTime, nextLocalTime, pairKey, pairSwissRound, parsePlayAt, pickMatchTime, WINDOW } from "../src";
import type { MatchRecord } from "../src";

const H = 3_600_000;
const MIN = 60_000;
// Sábado 19 dic 2026, 18:00 en CDMX = 20 dic 00:00 UTC.
const SAT18 = Date.UTC(2026, 11, 20, 0, 0);

describe("hora base", () => {
  it("valida HH:MM", () => {
    expect(parsePlayAt("20:00")).toEqual({ h: 20, m: 0 });
    expect(parsePlayAt("7:00")).toBeNull();
    expect(parsePlayAt("24:00")).toBeNull();
  });
  it("busca la siguiente vez que el reloj de México marca esa hora", () => {
    expect(nextLocalTime(SAT18, "20:00")).toBe(SAT18 + 2 * H);
    expect(nextLocalTime(SAT18, "18:00")).toBe(SAT18);
    expect(nextLocalTime(SAT18, "12:00")).toBe(SAT18 + 18 * H); // domingo a mediodía
  });
});

describe("hora de cada mesa", () => {
  const base = { pairedAt: SAT18, deadline: SAT18 + 24 * H, playAt: "20:00" };
  it("usa el primer horario que los dos marcaron, desde una hora después de emparejar", () => {
    const a = [SAT18 + 0 * H, SAT18 + 3 * H, SAT18 + 5 * H];
    const b = [SAT18 + 0 * H, SAT18 + 5 * H];
    // 18:00 es común pero no da tiempo de avisar: queda 23:00.
    expect(pickMatchTime({ ...base, a, b })).toEqual({ at: SAT18 + 5 * H, source: "comun" });
  });
  it("sin horario en común, o si alguien no marcó nada, queda la hora base", () => {
    expect(pickMatchTime({ ...base, a: [SAT18 + 3 * H], b: [SAT18 + 4 * H] })).toEqual({ at: SAT18 + 2 * H, source: "base" });
    expect(pickMatchTime({ ...base, a: [SAT18 + 3 * H], b: [] })).toEqual({ at: SAT18 + 2 * H, source: "base" });
  });
  it("si la hora base ya no cabe en la ronda, toma la última hora en punto que sí cabe", () => {
    const late = { ...base, pairedAt: SAT18 + 20 * H, a: [], b: [] }; // emparejó tarde: domingo 14:00
    expect(pickMatchTime(late).at).toBe(SAT18 + 23 * H);
    const odd = { ...base, pairedAt: SAT18 + 20 * H + 4 * MIN, deadline: SAT18 + 24 * H + 4 * MIN, a: [], b: [] };
    expect(pickMatchTime(odd).at).toBe(SAT18 + 23 * H);
  });
  it("la hora base cuenta con media hora de aviso", () => {
    // Emparejó a las 19:04: las 20:00 todavía cuentan (56 min), no se pasa al día siguiente.
    expect(pickMatchTime({ ...base, pairedAt: SAT18 + H + 4 * MIN, deadline: SAT18 + 25 * H, a: [], b: [] }).at).toBe(SAT18 + 2 * H);
    // A las 19:40 ya no: pasa a las 20:00 del día siguiente si cabe; si no, a la última hora que cabe.
    expect(pickMatchTime({ ...base, pairedAt: SAT18 + H + 40 * MIN, deadline: SAT18 + 25 * H + 40 * MIN, a: [], b: [] }).at).toBe(SAT18 + 24 * H);
  });
  it("un horario común que no termina antes del cierre no cuenta", () => {
    const a = [SAT18 + 23.5 * H];
    expect(pickMatchTime({ ...base, a, b: a }).source).toBe("base");
  });
});

describe("emparejar con horarios", () => {
  it("entre rivales igual de cercanos en puntos, prefiere a quien comparte horario", () => {
    const players = ["p1", "p2", "p3", "p4"].map((id) => ({ id }));
    const t = SAT18 + 2 * H;
    // Sin disponibilidad, con esta semilla p1 no queda con p4: con horario compartido sí.
    const plain = pairSwissRound({ players, matches: [], seed: "x" }).pairings;
    const p1 = plain.find((p) => p.a === "p1" || p.b === "p1")!;
    const rivalPlain = p1.a === "p1" ? p1.b : p1.a;
    const target = ["p2", "p3", "p4"].find((x) => x !== rivalPlain)!;
    const availability = new Map<string, number[]>([["p1", [t]], [target, [t]], ...["p2", "p3", "p4"].filter((x) => x !== target).map((x) => [x, [t + 5 * H]] as [string, number[]])]);
    const withAv = pairSwissRound({ players, matches: [], seed: "x", availability }).pairings;
    const m = withAv.find((p) => p.a === "p1" || p.b === "p1")!;
    expect([m.a, m.b]).toContain(target);
  });
  it("junta a quienes comparten horario aunque el primero en elegir no comparta con nadie", () => {
    const t = SAT18 + 4 * H;
    // Caso real de staging: p2 no comparte con nadie; p1 y s1 sí. Con cualquier semilla, p1 juega con s1.
    const players = ["p1", "p2", "p3", "s1"].map((id) => ({ id }));
    const availability = new Map([["p1", [t, t + H]], ["s1", [t + H]], ["p2", [t + 6 * H]]]);
    for (const seed of ["a", "b", "c", "d", "e", "f", "g", "h"]) {
      const { pairings } = pairSwissRound({ players, matches: [], seed, availability });
      expect(pairings.map((p) => pairKey(p.a, p.b!))).toContain(pairKey("p1", "s1"));
    }
  });
  it("nunca cambia la cercanía en puntos ni permite revanchas por el horario", () => {
    const players = ["a", "b", "c", "d"].map((id) => ({ id }));
    const matches: MatchRecord[] = [
      { round: 1, a: "a", b: "b", gamesA: 1, gamesB: 0, gameDraws: 0 },
      { round: 1, a: "c", b: "d", gamesA: 1, gamesB: 0, gameDraws: 0 },
    ];
    const t = SAT18 + 2 * H;
    // a y d comparten horario, pero a (3 pts) debe jugar con c (3 pts).
    const availability = new Map([["a", [t]], ["d", [t]], ["b", [t + H]], ["c", [t + 2 * H]]]);
    const { pairings, rematches } = pairSwissRound({ players, matches, seed: "r2", availability });
    expect(rematches).toBe(0);
    const keys = pairings.map((p) => pairKey(p.a, p.b!));
    expect(keys).toContain(pairKey("a", "c"));
    expect(keys).toContain(pairKey("b", "d"));
  });
});

describe("llegar a la mesa con hora fijada", () => {
  const at = SAT18 + 2 * H;
  const base = { roundStartedAt: SAT18, noShowMinutes: 15, meCheckedIn: true, rivalCheckedIn: false, matchOpen: true, scheduledAt: at };
  it("se reclama a los 15 minutos de la hora fijada, no del inicio de la ronda", () => {
    expect(canClaimNoShow({ ...base, now: at + 14 * MIN, meCheckinAt: at - 5 * MIN })).toBe(false);
    expect(canClaimNoShow({ ...base, now: at + 15 * MIN, meCheckinAt: at - 5 * MIN })).toBe(true);
  });
  it("una llegada de horas antes no cuenta, ni la tuya ni la del rival", () => {
    expect(canClaimNoShow({ ...base, now: at + 20 * MIN, meCheckinAt: at - 3 * H })).toBe(false);
    expect(canClaimNoShow({ ...base, now: at + 20 * MIN, meCheckinAt: at, rivalCheckinAt: at - 3 * H })).toBe(true);
    expect(canClaimNoShow({ ...base, now: at + 20 * MIN, meCheckinAt: at, rivalCheckinAt: at + 2 * MIN })).toBe(false);
  });
  it("la ventana de llegada del motor coincide", () => {
    expect(WINDOW.checkinEarlyMinutes).toBe(30);
    expect(checkedInOnTime(at - 30 * MIN, at)).toBe(true);
    expect(checkedInOnTime(at - 31 * MIN, at)).toBe(false);
    expect(checkedInOnTime(at + WINDOW.tableTolerance * MIN + 1, at)).toBe(false);
    expect(checkedInOnTime(at - 3 * H, null)).toBe(true);
  });
});
