import { NextResponse } from "next/server";
import { publicImage } from "@/lib/public-images";
import { PHOTO_VARIANTS } from "@/lib/web-images";

const BUCKETS: Record<string, string> = { profil: "user-avatars", entreprise: "company-photos" };

/** Sert les photos de profil et de prestations (buckets publics) sans exposer l'URL Supabase. `?w=640`, `?w=1280` ou `?w=card` : version allégée. */
export async function GET(req: Request, ctx: { params: Promise<{ path: string[] }> }) {
  const { path } = await ctx.params;
  const [kind, ...rest] = path;
  const bucket = BUCKETS[kind ?? ""];
  const key = rest.join("/");
  if (!bucket || !/^[0-9a-f-]{36}\/[A-Za-z0-9._-]{1,140}$/.test(key)) return new NextResponse(null, { status: 404 });
  const asked = new URL(req.url).searchParams.get("w");
  // Chemin unique à chaque envoi : mise en cache longue sans risque
  return publicImage(bucket, key, PHOTO_VARIANTS.find((v) => String(v) === asked), "public, max-age=86400, immutable");
}
