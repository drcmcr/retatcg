import { requireMe } from "@/lib/auth";
import { CAMPAIGN, campaignOn } from "@/lib/campaign";
import { inviteUrl, readInviteCookie } from "@/lib/invite";
import { siteOrigin } from "@/lib/share";
import { supabaseServer } from "@/lib/supabase/server";
import { InviteView, type Mine } from "./InviteView";

export const metadata = { title: "Invita amigos" };

export default async function Invitar() {
  const me = await requireMe("/invitar");
  const supabase = await supabaseServer();
  const on = campaignOn();
  const [{ data }, ranking, origin, pending] = await Promise.all([
    supabase.rpc("my_referrals"),
    on ? supabase.rpc("recruiter_ranking", { p_from: CAMPAIGN.from, p_to: CAMPAIGN.to, p_limit: 10 }) : Promise.resolve({ data: [] }),
    siteOrigin(),
    readInviteCookie(),
  ]);
  const m = data as Mine;
  return <InviteView m={m} url={inviteUrl(origin, m.code)} top={(ranking.data ?? []) as { username: string; active: number }[]} me={me.username} campaign={on} pending={pending} />;
}
