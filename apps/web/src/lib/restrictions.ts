// Texto de las restricciones de mazo para jugadores y staff.
export type Restrictions = {
  allowedSets?: string[]; upToReleaseOrder?: number; upToSetName?: string; bannedCards?: string[]; limitedCards?: string[];
  ex?: { kind: string; count?: number }; onlyDiamondRarity?: boolean; noPromos?: boolean; monotype?: string; freeText?: string; allowedArchetypes?: string[];
  /** Mazo libre sin registro: las faltas se reportan al juez (reportOnly del motor). */
  reportOnly?: boolean;
};

/** Prefijo de la regla de lista de mazos (el formulario de mazo la muestra como selector, no como casilla). */
export const ARCH_RULE = "Solo estos mazos: ";
export const allowedArchetypes = (raw: Record<string, unknown> | null | undefined): string[] => ((raw ?? {}) as Restrictions).allowedArchetypes ?? [];
/** Con lista cerrada (2 o más mazos) se declara eligiendo uno: sin captura y aprobado al instante (declaresByPick del motor). */
export const declaresByPick = (raw: Record<string, unknown> | null | undefined): boolean => allowedArchetypes(raw).length >= 2;

export function describeRestrictions(raw: Record<string, unknown> | null | undefined): string[] {
  const r = (raw ?? {}) as Restrictions;
  const out: string[] = [];
  if (r.upToSetName) out.push(`Sets hasta ${r.upToSetName}`);
  else if (r.allowedSets?.length) out.push(`Solo sets ${r.allowedSets.join(", ")}`);
  if (r.ex?.kind === "prohibidos") out.push("Sin Pokémon ex");
  if (r.ex?.kind === "sin_mega") out.push("Sin Mega ex");
  if (r.ex?.kind === "solo_ex") out.push("Solo Pokémon ex");
  if (r.ex?.kind === "maximo") out.push(`Máximo ${r.ex.count} ex`);
  if (r.bannedCards?.length) out.push(`Prohibidas: ${r.bannedCards.join(", ")}`);
  if (r.limitedCards?.length) out.push(`Limitadas a 1: ${r.limitedCards.join(", ")}`);
  if (r.onlyDiamondRarity) out.push("Solo rareza de rombos");
  if (r.noPromos) out.push("Sin promos");
  if (r.monotype) out.push(`Monotipo ${r.monotype}`);
  if (r.freeText?.trim()) out.push(r.freeText.trim());
  if (r.allowedArchetypes?.length) out.push(ARCH_RULE + r.allowedArchetypes.join(", "));
  return out;
}
