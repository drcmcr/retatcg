// Estado de una entrega de premio, igual para el ganador y para el staff.
export type Award = { prize_idx: number; images: string[];
  id: number; placement: number; kind: string; detail: string; choice_mode: "none" | "lista" | "libre"; options: string[]; choice: string | null;
  chosen_at: string | null; sent_at: string | null; delivered_at: string | null; received_at: string | null; problem_at: string | null;
  overdue_at: string | null; case_id: number | null; created_at: string;
};

export type AwardState = { tone: "ok" | "warn" | "err" | "cyan" | "muted"; icon: "check" | "clock" | "warn" | "flag" | "gift" | "user"; label: string };

export function awardState(a: Award): AwardState {
  if (a.received_at) return { tone: "ok", icon: "check", label: "Recibido" };
  if (a.problem_at) return { tone: "err", icon: "flag", label: "No llegó: con el juez" };
  if (a.delivered_at) return { tone: "cyan", icon: "check", label: "Entregado, falta que lo confirme el ganador" };
  if (a.overdue_at) return { tone: "err", icon: "warn", label: "Plazo vencido" };
  if (a.choice_mode !== "none" && !a.chosen_at) return { tone: "warn", icon: "clock", label: "Falta elegir" };
  if (a.sent_at) return { tone: "cyan", icon: "user", label: a.kind === "carta" ? "Solicitud de amistad enviada" : "Ganador contactado" };
  return { tone: "muted", icon: "gift", label: "Por entregar" };
}

export const awardLabel = (a: Pick<Award, "detail" | "choice">) => a.detail + (a.choice ? `: ${a.choice}` : "");
export const deadline = (a: Pick<Award, "created_at">, hours: number) => new Date(new Date(a.created_at).getTime() + hours * 3_600_000);
