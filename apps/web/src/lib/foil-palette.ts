// Colores del foil animado: los mismos de cada acabado (oscuro, medio, claro). El foil no agrega colores nuevos:
// mueve la luz y la sombra de los degradados que ya usan los marcos y las medallas.
import type { CSSProperties } from "react";

const RANK: Record<string, [string, string, string]> = {
  Explorador: ["#22222A", "#8A8A96", "#D6D6DD"],
  Rastreador: ["#10248A", "#2F55FF", "#A8B8FF"],
  Trampero: ["#0B4A3A", "#26A586", "#A6F2D8"],
  Cazador: ["#4A5058", "#9AA1AA", "#FFFFFF"],
  "Cazador Experto": ["#5A400C", "#C99A33", "#FFF4CC"],
  "Maestro Cazador": ["#5820FF", "#01EEFE", "#AAFF01"],
  Leyenda: ["#5820FF", "#01EEFE", "#FFFFFF"],
};
const MEDAL: Record<string, [string, string, string]> = {
  lc: ["#5E9400", "#01EEFE", "#EFFFC2"],
  cv: ["#2B1A8F", "#01EEFE", "#E2D8FF"],
  iso: ["#5820FF", "#01EEFE", "#AAFF01"],
  metal: ["#4A5058", "#B9BEC5", "#FFFFFF"],
  flat: ["#2A2A33", "#6E6E7A", "#C8C8D0"],
};

const vars = ([c1, c2, c3]: [string, string, string]) => ({ "--c1": c1, "--c2": c2, "--c3": c3 }) as CSSProperties;
export const rankFoil = (rank: string) => vars(RANK[rank] ?? RANK.Explorador!);
export const medalFoil = (finish: string) => vars(MEDAL[finish] ?? MEDAL.flat!);
