"use server";
import { callRpc, type ActionResult } from "@/lib/server-action";

/** Cerrar la ventana de recompensas: lo que mostró no vuelve a salir. */
export async function markRewardsSeen(): Promise<ActionResult> {
  return callRpc("mark_rewards_seen");
}
