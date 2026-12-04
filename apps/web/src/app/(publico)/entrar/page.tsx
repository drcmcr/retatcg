import { Icon } from "@/components/Icon";
import { inviteOwner, readInviteCookie } from "@/lib/invite";
import { EmailForm } from "./EmailForm";

export const metadata = { title: "Entrar" };

export default async function Entrar({ searchParams }: { searchParams: Promise<{ siguiente?: string; error?: string }> }) {
  const sp = await searchParams;
  const invitedBy = await inviteOwner(await readInviteCookie());
  return (
    <main className="app">
      <div className="screen">
        {invitedBy && <div className="banner n4 row" style={{ gap: 8, background: "var(--surface)", color: "var(--ink)" }}><Icon name="users" size={18} className="lime" />{invitedBy} te invitó a Reta. Crea tu cuenta y juega tu primer torneo.</div>}
        <EmailForm next={sp.siguiente} linkError={sp.error === "enlace"} />
      </div>
    </main>
  );
}
