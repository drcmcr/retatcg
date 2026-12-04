import { after } from "next/server";
import { BottomNav } from "@/components/BottomNav";
import { LiveRefresh } from "@/components/client";
import { RewardsWindow, type Rewards } from "@/components/RewardsWindow";
import { requireMe } from "@/lib/auth";
import { whatsNow } from "@/lib/queries";
import { supabaseServer } from "@/lib/supabase/server";

/** Pantallas del jugador: cuenta completa y barra inferior con el botón de "lo que te toca". */
export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const me = await requireMe();
  const supabase = await supabaseServer();
  const [{ center }, rewards] = await Promise.all([whatsNow(me.id), supabase.rpc("my_unseen_rewards").then((r) => r.data as Rewards | null)]);
  // Marca actividad (como mucho cada 12 h) sin retrasar la pantalla. El cliente se crea antes: after() no puede leer cookies.
  after(async () => { await supabase.rpc("touch_seen"); });
  return (
    <div className="app nav-pad">
      {children}
      <BottomNav center={center} />
      {rewards && <RewardsWindow key={JSON.stringify(rewards)} data={rewards} />}
      <LiveRefresh channel={`yo-${me.id}`} watch={[{ table: "notifications", filter: `user_id=eq.${me.id}` }]} />
    </div>
  );
}
