import { ImageResponse } from "next/og";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { identicon } from "@/components/Identicon";
import { RANK_FINISH, rankFromPR } from "@/lib/game";
import { medalBody, medalSvg } from "@/lib/medal-art";
import { tierText } from "@/lib/medal-types";
import { cardMedals, userMedals } from "@/lib/medals";
import { ogCardTree } from "@/lib/og-card";
import { qrSvg, siteOrigin } from "@/lib/share";
import { supabaseServer } from "@/lib/supabase/server";

// Tarjeta para compartir (historia 9:16 o publicación 4:5). Nunca lleva nombre en Pocket ni ID de amigo.
const fonts = Promise.all(["bricolage800.woff", "bricolage700.woff", "jersey20.woff", "jetbrains700.woff"].map((f) => readFile(join(process.cwd(), "assets/og", f))));

export async function GET(req: Request, { params }: { params: Promise<{ username: string }> }) {
  const { username } = await params;
  const format = new URL(req.url).searchParams.get("f") === "post" ? "post" : "story";
  const supabase = await supabaseServer();
  const { data: p } = await supabase.from("profiles").select("id,username,title_medal,title_form,title_medal_id,showcase,is_private").ilike("username", username.replace(/[%_]/g, "\\$&")).maybeSingle();
  if (!p) return new Response("No encontramos a ese jugador.", { status: 404 });
  const { data: season } = await supabase.from("seasons").select("id").is("closed_at", null).order("id", { ascending: false }).limit(1).maybeSingle();
  const { data: ps } = await supabase.from("player_seasons").select("pr").eq("user_id", p.id).eq("season_id", season?.id ?? 1).maybeSingle();
  const pr = ps?.pr ?? 0;
  const r = rankFromPR(pr);
  const { title, showcase } = cardMedals(await userMedals(p.id), p);
  const [b800, b700, j20, mono] = await fonts;
  // El QR lleva a tu perfil público; si tu perfil es privado no sale (el enlace no mostraría nada).
  const profileUrl = `${await siteOrigin()}/jugador/${encodeURIComponent(p.username)}`;
  const next = r.toNext === null ? "Leyenda de la temporada" : r.name === "Maestro Cazador" && r.division === "I" ? `${r.toNext} PR para Leyenda` : `${r.progress} / 100 PR para la siguiente división`;
  const W = 1080, H = format === "story" ? 1920 : 1350;

  return new ImageResponse(
    ogCardTree({
      username: p.username, season: season?.id ?? 1, pr, isPrivate: !!p.is_private,
      rankLabel: `${r.name} ${r.division}`, finish: RANK_FINISH[r.name] ?? "#4A4A56", filled: Math.round((r.progress / 100) * 20),
      next: p.is_private ? "" : next,
      identicon: identicon(p.id),
      title: title ? { text: title.text, svg: title.spec ? medalSvg(title.spec, 40) : null, h: title.spec ? medalBody(title.spec).h : 48 } : null,
      showcase: showcase.map((m) => ({ name: m.name, tier: tierText(m), svg: medalSvg(m.spec, 120), h: medalBody(m.spec).h })),
      qr: p.is_private ? null : { svg: await qrSvg(profileUrl), url: profileUrl.replace(/^https?:\/\//, "") },
    }, format),
    {
      width: W, height: H,
      fonts: [
        { name: "Bricolage", data: b800, weight: 800, style: "normal" },
        { name: "Bricolage", data: b700, weight: 700, style: "normal" },
        { name: "Jersey", data: j20, weight: 400, style: "normal" },
        { name: "Mono", data: mono, weight: 700, style: "normal" },
      ],
      headers: { "Cache-Control": "public, max-age=300" },
    },
  );
}
