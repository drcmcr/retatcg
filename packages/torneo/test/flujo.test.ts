import { describe, expect, it } from "vitest";
import { autoAdvanceDue, canClaimNoShow, TIMING } from "../src";

const MIN = 60_000;

describe("ausencia en la mesa", () => {
  const base = { roundStartedAt: 0, now: 10 * MIN, noShowMinutes: 10, meCheckedIn: true, rivalCheckedIn: false, matchOpen: true };
  it("quien llegó reclama la victoria cuando pasa el tiempo y el rival no llegó", () => {
    expect(canClaimNoShow(base)).toBe(true);
    expect(canClaimNoShow({ ...base, now: 9 * MIN })).toBe(false);
  });
  it("no se puede si el rival llegó, si yo no llegué, si la mesa cerró o si solo decide el juez", () => {
    expect(canClaimNoShow({ ...base, rivalCheckedIn: true })).toBe(false);
    expect(canClaimNoShow({ ...base, meCheckedIn: false })).toBe(false);
    expect(canClaimNoShow({ ...base, matchOpen: false })).toBe(false);
    expect(canClaimNoShow({ ...base, noShowMinutes: null })).toBe(false);
  });
  it("el tiempo en pausa no cuenta para llegar a la mesa", () => {
    expect(canClaimNoShow({ ...base, now: 12 * MIN, pausedMs: 5 * MIN })).toBe(false);
    expect(canClaimNoShow({ ...base, now: 15 * MIN, pausedMs: 5 * MIN })).toBe(true);
  });
  it("avisa al ausente antes de que se pueda reclamar", () => {
    expect(Math.max(...TIMING.absentNudges)).toBeLessThan(TIMING.noShowClaim.min + 3);
    expect(TIMING.noShowClaim.default).toBeGreaterThan(Math.max(...TIMING.absentNudges));
  });
});

describe("avance automático de ronda", () => {
  const base = { enabled: true, pace: "en_vivo" as const, allConfirmed: true, readyAt: 0, now: TIMING.autoAdvanceGrace * 1000, openCases: 0, paused: false, held: false, nextInSameSession: true };
  it("empareja sola un minuto después de la última confirmación", () => {
    expect(autoAdvanceDue(base)).toBe(true);
    expect(autoAdvanceDue({ ...base, now: 30_000 })).toBe(false);
  });
  it("espera si hay casos abiertos, pausa, freno del staff o mesas sin confirmar", () => {
    expect(autoAdvanceDue({ ...base, openCases: 1 })).toBe(false);
    expect(autoAdvanceDue({ ...base, paused: true })).toBe(false);
    expect(autoAdvanceDue({ ...base, held: true })).toBe(false);
    expect(autoAdvanceDue({ ...base, allConfirmed: false, readyAt: null })).toBe(false);
  });
  it("apagado o por ventana no aplica; por jornadas no salta a otra fecha", () => {
    expect(autoAdvanceDue({ ...base, enabled: false })).toBe(false);
    expect(autoAdvanceDue({ ...base, pace: "ventana" })).toBe(false);
    expect(autoAdvanceDue({ ...base, pace: "jornadas", nextInSameSession: false })).toBe(false);
    expect(autoAdvanceDue({ ...base, pace: "jornadas" })).toBe(true);
  });
  it("después de la final el torneo se cierra solo, también por jornadas", () => {
    expect(autoAdvanceDue({ ...base, pace: "jornadas", nextInSameSession: false, isFinal: true })).toBe(true);
    expect(autoAdvanceDue({ ...base, pace: "jornadas", nextInSameSession: false, isFinal: true, held: true })).toBe(false);
  });
});
