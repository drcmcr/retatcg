import { describe, expect, it } from "vitest";
import {
  assignGroups, effectiveGroups, groupLetter, groupStageRoundActive, groupRoundCount, groupStageRound, groupStageRounds, groupsPlannedRounds,
  playoffFirstRound, playoffSeeds, roundRobinRound,
} from "../src";

const ids = (n: number) => Array.from({ length: n }, (_, i) => `p${i + 1}`);

describe("reparto en grupos", () => {
  it("en serpiente: tamaños parejos y fuertes repartidos", () => {
    const g = assignGroups(ids(10), 3);
    expect(g.map((x) => x.length)).toEqual([3, 3, 4]);
    expect(g[0]).toEqual(["p1", "p6", "p7"]);
    expect(g[2]).toEqual(["p3", "p4", "p9", "p10"]);
    expect(groupLetter(0) + groupLetter(3)).toBe("AD");
  });
});

describe("todos contra todos", () => {
  for (const size of [3, 4, 5, 6, 7, 8]) {
    it(`grupo de ${size}: cada par se juega una sola vez y nadie juega dos veces en una ronda`, () => {
      const g = ids(size);
      const seen = new Set<string>();
      let byes = 0;
      for (let r = 1; r <= groupRoundCount(size); r++) {
        const round = roundRobinRound(g, r);
        const inRound = round.flatMap((p) => [p.a, p.b]).filter(Boolean);
        expect(new Set(inRound).size).toBe(inRound.length);
        for (const p of round) {
          if (p.b === null) { byes++; continue; }
          const key = [p.a, p.b].sort().join("|");
          expect(seen.has(key)).toBe(false);
          seen.add(key);
        }
      }
      expect(seen.size).toBe((size * (size - 1)) / 2);
      expect(byes).toBe(size % 2 === 1 ? size : 0);
    });
  }
  it("fuera de rango no hay mesas", () => {
    expect(roundRobinRound(ids(4), 0)).toEqual([]);
    expect(roundRobinRound(ids(4), 4)).toEqual([]);
  });
  it("una ronda de toda la fase numera mesas de corrido y deja los byes al final", () => {
    const groups = assignGroups(ids(7), 2); // 4 y 3
    const r1 = groupStageRound(groups, 1);
    expect(r1.map((p) => p.table)).toEqual([1, 2, 3, 4]);
    expect(r1.at(-1)!.b).toBeNull();
    expect(r1.filter((p) => p.b !== null).every((p) => groups[p.group]!.includes(p.a) && groups[p.group]!.includes(p.b!))).toBe(true);
  });
  it("rondas planeadas: grupos de hasta 6 (5 rondas) + play offs de 8 (3 rondas)", () => {
    expect(groupStageRounds(24, 4)).toBe(5);
    expect(groupStageRounds(23, 4)).toBe(5);
    expect(groupStageRounds(21, 4)).toBe(5); // grupos de 6,5,5,5
    expect(groupsPlannedRounds(24, 4, 2)).toBe(8);
  });
});

describe("play offs", () => {
  const ranked = [["A1", "A2", "A3"], ["B1", "B2", "B3"], ["C1", "C2", "C3"], ["D1", "D2", "D3"]];
  it("siembra: primero los 1.º y luego los 2.º en orden invertido", () => {
    expect(playoffSeeds(ranked, 2)).toEqual(["A1", "B1", "C1", "D1", "D2", "C2", "B2", "A2"]);
  });
  it("4 grupos, pasan 2: nadie enfrenta a alguien de su grupo en la primera ronda", () => {
    const r = playoffFirstRound(ranked, 2);
    expect(r).toHaveLength(4);
    for (const p of r) expect(p.a[0]).not.toBe(p.b![0]);
    expect(r.find((p) => p.a === "A1")!.b![1]).toBe("2"); // el mejor 1.º contra un 2.º
  });
  it("2 grupos, pasan 2: cruce A1–B2 y B1–A2", () => {
    const r = playoffFirstRound([["A1", "A2"], ["B1", "B2"]], 2);
    const pairs = r.map((p) => [p.a, p.b].sort().join("-")).sort();
    expect(pairs).toEqual(["A1-B2", "A2-B1"]);
  });
  it("3 grupos, pasan 2 (6 jugadores): los mejores 1.º con bye y sin choques de grupo", () => {
    const r = playoffFirstRound([["A1", "A2"], ["B1", "B2"], ["C1", "C2"]], 2);
    const played = r.filter((p) => p.b !== null);
    expect(r.filter((p) => p.b === null).map((p) => p.a).sort()).toEqual(["A1", "B1"]);
    for (const p of played) expect(p.a[0]).not.toBe(p.b![0]);
  });
  it("si un grupo se queda corto (retiros), pasan los que hay", () => {
    expect(playoffSeeds([["A1"], ["B1", "B2"]], 2)).toEqual(["A1", "B1", "B2"]);
  });
});

describe("grupos con pocos jugadores o retiros", () => {
  it("si no alcanzan 3 por grupo, se arman menos grupos", () => {
    expect(effectiveGroups(24, 4)).toBe(4);
    expect(effectiveGroups(10, 4)).toBe(3);
    expect(effectiveGroups(4, 2)).toBe(1);
    expect(effectiveGroups(2, 2)).toBe(1);
  });
  it("quien iba contra un retirado recibe bye; dos retirados no juegan", () => {
    const groups = [["a", "b", "c", "d"]];
    const full = groupStageRound(groups, 1);
    const rival = full.find((p) => p.a === "a" || p.b === "a")!;
    const other = rival.a === "a" ? rival.b! : rival.a;
    const r = groupStageRoundActive(groups, 1, new Set([other]));
    expect(r.find((p) => p.a === "a")!.b).toBeNull();
    expect(r.flatMap((p) => [p.a, p.b])).not.toContain(other);
    expect(groupStageRoundActive(groups, 1, new Set(["a", other])).every((p) => p.a !== "a" && p.a !== other)).toBe(true);
  });
});
