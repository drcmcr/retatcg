import { describe, expect, it } from "vitest";
import {
  countTopMedals, defaultMedalConfig, FINAL_INVITE, medalStructure, medalTier, medalTitle, medalTopSize, meetsRequirement,
  recruiterMedalSpec, seasonMedalTier, tournamentMedalSpec, validateMedalConfig, type EarnedMedal,
} from "../src";

describe("medallas de torneo", () => {
  it("la categoría decide la estructura", () => {
    expect(medalStructure("casual", false)).toEqual({ base: "cuadrado", gems: "una", ribbon: false });
    expect(medalStructure("comunitario", false)).toEqual({ base: "rombo", gems: "una", ribbon: false });
    expect(medalStructure("clasificatorio", false)).toEqual({ base: "hexagono", gems: "dos", ribbon: false });
    expect(medalStructure("mayor", false)).toEqual({ base: "estrella4", gems: "dos", ribbon: false });
    expect(medalStructure("comunitario", true)).toEqual({ base: "estrelladoble", gems: "constelacion", ribbon: true });
  });

  it("el top crece con el torneo y las especiales pueden fijarlo", () => {
    expect([2, 7, 8, 15, 16, 40].map((n) => medalTopSize(n))).toEqual([2, 2, 4, 4, 8, 8]);
    expect(medalTopSize(5, 4)).toBe(4);
  });

  it("reparte campeón, top y participante por lugar", () => {
    const tiers = (n: number, cat: "comunitario" | "casual" = "comunitario", special = false, top?: number) =>
      Array.from({ length: n }, (_, i) => medalTier(i + 1, n, cat, special, top));
    expect(tiers(5)).toEqual(["campeon", "top", "participante", "participante", "participante"]);
    expect(tiers(10).filter((t) => t === "top").length).toBe(3); // top 4 = 2.º a 4.º
    expect(tiers(16).filter((t) => t === "top").length).toBe(7);
    expect(tiers(6, "casual").every((t) => t === "participante")).toBe(true);
    // Copa Pioneros: top 4 anunciado aunque terminen 5.
    expect(tiers(5, "comunitario", true, 4)).toEqual(["campeon", "top", "top", "top", "participante"]);
    expect(() => medalTier(0, 5, "comunitario")).toThrow();
  });

  it("valida la gema que elige el organizador", () => {
    expect(validateMedalConfig({ gem: "circulo", color: "cian", gradient: "lc" }, "comunitario", false)).toEqual([]);
    expect(validateMedalConfig({ gem: "rombo", color: "cian", gradient: "lc" }, "comunitario", false)[0]).toMatch(/misma forma/);
    expect(validateMedalConfig({ gem: "hexagono", color: "lima", gradient: "cv" }, "clasificatorio", false)[0]).toMatch(/misma forma/);
    expect(validateMedalConfig({ gem: "circulo", color: "lima", gradient: "iso" }, "comunitario", false)[0]).toMatch(/empieza el degradado/);
    expect(validateMedalConfig({ gem: "circulo", color: "cian", gradient: "cv" }, "comunitario", false)[0]).toMatch(/empieza el degradado/);
    expect(validateMedalConfig({ gem: "circulo", color: "cian", gradient: "lc" }, "comunitario", false, [{ gem: "circulo", color: "cian" }])[0]).toMatch(/ya la usa/);
    expect(validateMedalConfig({ gem: "trapecio" as never, color: "cian", gradient: "lc" }, "comunitario", false)[0]).toMatch(/forma/);
    expect(validateMedalConfig({ gradient: "iso", ribbon: ["lima", "cian"] }, "comunitario", true)).toEqual([]);
    expect(validateMedalConfig({ gradient: "iso", ribbon: ["lima", "lima"] }, "comunitario", true)[0]).toMatch(/listón/);
  });

  it("propone una medalla válida que no se repite", () => {
    const used = [{ gem: "circulo" as const, color: "cian" as const }];
    const cfg = defaultMedalConfig("comunitario", false, used);
    expect(validateMedalConfig(cfg, "comunitario", false, used)).toEqual([]);
    expect(defaultMedalConfig("comunitario", true).ribbon).toEqual(["lima", "cian"]);
  });

  it("guarda lo que se dibuja con cada medalla", () => {
    const s = tournamentMedalSpec("comunitario", true, { gem: "circulo", color: "blanco", gradient: "iso", ribbon: ["lima", "cian"] }, "top", 4, true);
    expect(s).toMatchObject({ base: "estrelladoble", gems: "constelacion", ribbon: ["lima", "cian"], tier: "top", top: 4, holoTop: true });
    expect(tournamentMedalSpec("mayor", false, { gem: "hexagono", color: "violeta", gradient: "iso" }, "campeon", 4).ribbon).toBeNull();
  });
});

describe("temporada, reclutador y requisitos", () => {
  it("la medalla de temporada sale del rango más alto", () => {
    expect([0, 2, 3, 4, 5, 6].map(seasonMedalTier)).toEqual(["participante", "participante", "top", "top", "campeon", "campeon"]);
    expect(recruiterMedalSpec("top")).toMatchObject({ kind: "reclutador", base: "estrelladoble", ribbon: ["lima", "blanco"] });
  });

  it("cuenta medallas Top de comunitario o superior", () => {
    const m: EarnedMedal[] = [
      { kind: "torneo", tier: "campeon", category: "comunitario" }, { kind: "torneo", tier: "top", category: "mayor" },
      { kind: "torneo", tier: "participante", category: "clasificatorio" }, { kind: "torneo", tier: "campeon", category: "casual" },
      { kind: "temporada", tier: "campeon", category: null },
    ];
    expect(countTopMedals(m)).toBe(2);
    expect(countTopMedals(m, "clasificatorio")).toBe(1);
  });

  it("entra quien cumple cualquiera de los requisitos", () => {
    const tops: EarnedMedal[] = Array.from({ length: 3 }, () => ({ kind: "torneo", tier: "top", category: "comunitario" }));
    expect(meetsRequirement(FINAL_INVITE, { rankIndex: 4, seasonMedals: [] })).toBe(true);
    expect(meetsRequirement(FINAL_INVITE, { rankIndex: 1, seasonMedals: tops })).toBe(true);
    expect(meetsRequirement(FINAL_INVITE, { rankIndex: 3, seasonMedals: tops.slice(0, 2) })).toBe(false);
    expect(meetsRequirement({ minRank: null, medals: null }, { rankIndex: 0, seasonMedals: [] })).toBe(true);
    expect(meetsRequirement({ minRank: 2, medals: null }, { rankIndex: 1, seasonMedals: tops })).toBe(false);
  });

  it("los títulos salen de medallas de campeón y top", () => {
    expect(medalTitle("campeon", 4, "Copa Pioneros")).toBe("Campeón · Copa Pioneros");
    expect(medalTitle("campeon", 4, "Copa Pioneros", "b")).toBe("Campeona · Copa Pioneros");
    expect(medalTitle("top", 4, "Copa Pioneros")).toBe("Top 4 · Copa Pioneros");
    expect(medalTitle("participante", 4, "Copa Pioneros")).toBeNull();
  });
});
