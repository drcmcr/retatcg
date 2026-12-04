// Enlace de invitación: guarda el código 30 días y manda a crear cuenta (o a "Invita amigos" si ya tiene sesión).
import { NextResponse, type NextRequest } from "next/server";
import { normalizeInviteCode } from "@reta/torneo";
import { getUser } from "@/lib/auth";
import { INVITE_COOKIE } from "@/lib/invite";

export async function GET(req: NextRequest, { params }: { params: Promise<{ code: string }> }) {
  const code = normalizeInviteCode((await params).code);
  if (!code) return NextResponse.redirect(new URL("/", req.url));
  const user = await getUser();
  const res = NextResponse.redirect(new URL(user ? "/invitar" : "/entrar", req.url));
  res.cookies.set(INVITE_COOKIE, code, { maxAge: 30 * 86_400, httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/" });
  return res;
}
