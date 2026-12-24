import { NextResponse } from "next/server";
import { publicImage } from "@/lib/public-images";
import { LOGO_SIZE } from "@/lib/web-images";

/** Sert les logos d'entreprise (bucket public) sans exposer l'URL Supabase au navigateur. `?s=256` : version allégée des pages. */
export async function GET(req: Request, ctx: RouteContext<"/api/logos/[...path]">) {
  const key = (await ctx.params).path.join("/");
  if (!/^[0-9a-f-]{36}\/[A-Za-z0-9._-]{1,140}$/.test(key)) return new NextResponse(null, { status: 404 });
  return publicImage("company-logos", key, new URL(req.url).searchParams.get("s") === String(LOGO_SIZE) ? "logo" : undefined, "public, max-age=3600");
}
