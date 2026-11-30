"use server";
import { callRpc } from "@/lib/server-action";

/** Premios: la base valida quién puede hacer cada paso. */
export async function choosePrize(award: number, choice: string) { return callRpc("choose_prize", { p_award: award, p_choice: choice }); }
export async function setPrizeOptions(award: number, options: string[], images?: string[]) { return callRpc("set_prize_options", { p_award: award, p_options: options, ...(images ? { p_images: images } : {}) }); }
export async function prizeStep(award: number, step: "enviado" | "contactado" | "entregado") { return callRpc("prize_step", { p_award: award, p_step: step }); }
export async function confirmPrize(award: number, ok: boolean) { return callRpc("confirm_prize", { p_award: award, p_ok: ok }); }
