import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { LIGHT_CACHE, PHOTO_WIDTHS, lightImage, webPhoto } from "@/lib/web-images";

const BUCKETS: Record<string, string> = { profil: "user-avatars", entreprise: "company-photos" };

/** Sert les photos de profil et de prestations (buckets publics) sans exposer l'URL Supabase. `?w=640` ou `?w=1280` : version allégée. */
export async function GET(req: Request, ctx: { params: Promise<{ path: string[] }> }) {
  const { path } = await ctx.params;
  const [kind, ...rest] = path;
  const bucket = BUCKETS[kind ?? ""];
  const key = rest.join("/");
  if (!bucket || !/^[0-9a-f-]{36}\/[A-Za-z0-9._-]{1,140}$/.test(key)) return new NextResponse(null, { status: 404 });
  const { data, error } = await createAdminClient().storage.from(bucket).download(key);
  if (error || !data) return new NextResponse(null, { status: 404 });
  const width = PHOTO_WIDTHS.find((w) => String(w) === new URL(req.url).searchParams.get("w"));
  if (width) {
    const light = await lightImage(data, (b) => webPhoto(b, width));
    return new NextResponse(light.body, { headers: { "Content-Type": light.type, "Cache-Control": LIGHT_CACHE, "X-Content-Type-Options": "nosniff" } });
  }
  return new NextResponse(data, {
    headers: {
      "Content-Type": data.type || "application/octet-stream",
      // Chemin unique à chaque envoi : mise en cache longue sans risque
      "Cache-Control": "public, max-age=86400, immutable",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
