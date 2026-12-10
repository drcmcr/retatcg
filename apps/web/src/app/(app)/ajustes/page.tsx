import Link from "@/components/Link";
import { signOut } from "@/actions/auth";
import { Icon } from "@/components/Icon";
import { TopBar } from "@/components/ui";
import { requireMe } from "@/lib/auth";
import { supabaseServer } from "@/lib/supabase/server";
import { SettingsToggles } from "./SettingsToggles";

export const metadata = { title: "Ajustes" };

export default async function Ajustes() {
  const me = await requireMe("/ajustes");
  const supabase = await supabaseServer();
  const { data: priv } = await supabase.from("profile_private").select("pocket_name,friend_id,timezone,notify,reduce_motion").eq("user_id", me.id).single();
  const row = (href: string, icon: Parameters<typeof Icon>[0]["name"], title: string, sub?: string) => (
    <Link href={href} className="li n4"><Icon name={icon} /><span className="grow"><span className="ttl">{title}</span>{sub && <span className="xs">{sub}</span>}</span><Icon name="right" size={20} /></Link>
  );
  return (
    <main className="screen">
      <TopBar title="Ajustes" back="/perfil" />
      {(me.isOrganizer || me.roles.length > 0) && (
        <section className="col" style={{ gap: 8 }} aria-label="Staff">
          <span className="lbl" style={{ fontSize: 16 }}>Staff</span>
          <Link href="/staff" className="btn v n4"><Icon name="shield" size={20} />Panel del staff</Link>
        </section>
      )}
      <section className="col" style={{ gap: 8 }} aria-label="Cuenta">
        <span className="lbl" style={{ fontSize: 16 }}>Cuenta</span>
        <div className="list">{row("/perfil/editar", "user", "Editar perfil y datos de Pocket", me.email ?? undefined)}</div>
      </section>
      <section className="col" style={{ gap: 8 }} aria-label="Avisos y privacidad">
        <span className="lbl" style={{ fontSize: 16 }}>Avisos y privacidad</span>
        <SettingsToggles isPrivate={me.isPrivate} notify={(priv?.notify ?? {}) as Record<string, boolean>} reduceMotion={!!priv?.reduce_motion}
          pocket={{ name: priv?.pocket_name ?? "", friendId: priv?.friend_id ?? "", tz: priv?.timezone ?? "America/Mexico_City" }} />
      </section>
      <section className="col" style={{ gap: 8 }} aria-label="Ayuda">
        <span className="lbl" style={{ fontSize: 16 }}>Ayuda</span>
        <div className="list">
          {row("/guia", "doc", "Guía de Reta", "Cómo funciona todo, paso a paso")}
          {row("/ayuda", "info", "Preguntas frecuentes y reglamento")}
          {row("/instalar", "phone", "Instalar la app y activar avisos")}
        </div>
      </section>
      <section className="col" style={{ gap: 8 }} aria-label="Tus datos">
        <span className="lbl" style={{ fontSize: 16 }}>Tus datos</span>
        <div className="list">
          {row("/ajustes/privacidad", "lock", "Privacidad y datos", "Descargar o eliminar")}
          {row("/legal/privacidad", "doc", "Aviso de privacidad y términos")}
        </div>
      </section>
      <form action={signOut}><button className="btn g n4"><Icon name="out" size={20} />Cerrar sesión</button></form>
      <p className="xs" style={{ textAlign: "center" }}>Reta no está afiliada a The Pokémon Company ni a Nintendo.</p>
    </main>
  );
}
