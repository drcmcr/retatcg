import { describe, expect, it } from "vitest";
import {
  BADGES, BADGE_INFO, EVENT_DESIGNS, eventTier, INVITE_ALPHABET, PRIORITY_MIN_ACTIVE, editionLabel, eventEditions, finishedTournament, hasPriority,
  nextRecruiterTier, normalizeInviteCode, priorityEndsAt, recruiterBadges,
} from "../src";

describe("invitaciones", () => {
  it("normaliza códigos y rechaza caracteres confusos", () => {
    expect(normalizeInviteCode("ab3-k7m")).toBe("AB3K7M");
    expect(normalizeInviteCode(" ab 3k7m ")).toBe("AB3K7M");
    expect(normalizeInviteCode("AB0K7M")).toBeNull(); // 0 se confunde con O
    expect(normalizeInviteCode("ABIK7M")).toBeNull(); // I se confunde con 1
    expect(normalizeInviteCode("ABK7M")).toBeNull();
    expect(normalizeInviteCode(null)).toBeNull();
    expect(INVITE_ALPHABET).not.toMatch(/[01ILO]/);
  });

  it("solo cuenta quien terminó el torneo", () => {
    expect(finishedTournament("checked_in", true)).toBe(true);
    expect(finishedTournament("dropped", true)).toBe(false);
    expect(finishedTournament("no_show", false)).toBe(false);
    expect(finishedTournament("checked_in", false)).toBe(false);
  });

  it("niveles de Reclutador", () => {
    expect(recruiterBadges(0)).toEqual([]);
    expect(recruiterBadges(1)).toEqual(["reclutador1"]);
    expect(recruiterBadges(4)).toEqual(["reclutador1", "reclutador3"]);
    expect(recruiterBadges(9)).toEqual(["reclutador1", "reclutador3", "reclutador5"]);
    expect(nextRecruiterTier(0)).toEqual({ badge: "reclutador1", need: 1, missing: 1 });
    expect(nextRecruiterTier(2)).toEqual({ badge: "reclutador3", need: 3, missing: 1 });
    expect(nextRecruiterTier(5)).toBeNull();
  });

  it("Fundador (Reta Zero) y Cumbre (Copa Pioneros) son diseños distintos", () => {
    expect(EVENT_DESIGNS).toEqual(["fundador", "cumbre"]);
  });

  it("insignia exclusiva: la edición sale del lugar final entre quienes terminaron", () => {
    const e = eventEditions([{ u: "c", placement: 5 }, { u: "a", placement: 1 }, { u: "b", placement: 3 }]);
    expect(e.map((x) => [x.u, x.edition, x.total])).toEqual([["a", 1, 3], ["b", 2, 3], ["c", 3, 3]]);
    expect(editionLabel(1, 14)).toBe("Nº 001 de 014");
  });

  it("versión premium de la insignia para el top 4", () => {
    expect([1, 4, 5, 14].map((p) => eventTier(p))).toEqual(["premium", "premium", "base", "base"]);
    expect(eventTier(8, 8)).toBe("premium");
  });

  it("inscripción prioritaria con 2 amigos activos", () => {
    expect(PRIORITY_MIN_ACTIVE).toBe(2);
    expect(hasPriority(1)).toBe(false);
    expect(hasPriority(2)).toBe(true);
    const open = new Date("2026-12-04T18:00:00Z");
    expect(priorityEndsAt(open, 24)?.toISOString()).toBe("2026-12-05T18:00:00.000Z");
    expect(priorityEndsAt(open, 0)).toBeNull();
    expect(priorityEndsAt(null, 24)).toBeNull();
  });

  it("cada insignia tiene nombre y cómo se gana", () => {
    for (const b of BADGES) expect(BADGE_INFO[b].name.length).toBeGreaterThan(2);
  });
});
