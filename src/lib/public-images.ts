import "server-only";
import { unstable_cache } from "next/cache";
import { NextResponse } from "next/server";
import { logServerError } from "@/lib/errors";
import { createAdminClient } from "@/lib/supabase/admin";
import { LIGHT_CACHE, webLogo, webPhoto, type PhotoVariant } from "@/lib/web-images";

/** Fichier absent du stockage (à distinguer d'une panne passagère). */
class Missing extends Error {}

/** Lit un fichier du stockage ; une panne passagère est réessayée une fois. */
export async function readFile(bucket: string, key: string): Promise<Blob> {
  for (let n = 0; ; n++) {
    const { data, error } = await createAdminClient().storage.from(bucket).download(key);
    if (data) return data;
    const status = Number((error as { status?: number; originalError?: { status?: number } } | null)?.status ?? (error as { originalError?: { status?: number } } | null)?.originalError?.status);
    if (status === 400 || status === 404) throw new Missing();
    if (n >= 1) throw error ?? new Error("stockage indisponible");
    await new Promise((r) => setTimeout(r, 300));
  }
}

/**
 * Version allégée, gardée d'une mise en ligne à l'autre : sans cela, chaque mise en ligne vide le réseau et la première
 * visite recalcule toutes les images (jusqu'à une seconde chacune). Un échec n'est jamais gardé.
 */
const light = unstable_cache(
  async (bucket: string, key: string, variant: PhotoVariant | "logo") => {
    const file = Buffer.from(await (await readFile(bucket, key)).arrayBuffer());
    return (await (variant === "logo" ? webLogo(file) : webPhoto(file, variant))).toString("base64");
  },
  ["public-light-image-v1"],
  { revalidate: 30 * 86_400 },
);

const NOSNIFF = { "X-Content-Type-Options": "nosniff" };

/** Réponse d'une image publique : allégée si une taille est demandée, sinon le fichier d'origine. */
export async function publicImage(bucket: string, key: string, variant: PhotoVariant | "logo" | undefined, originalCache: string): Promise<NextResponse> {
  try {
    if (variant) {
      try {
        const body = new Uint8Array(Buffer.from(await light(bucket, key, variant), "base64"));
        return new NextResponse(body, { headers: { ...NOSNIFF, "Content-Type": "image/webp", "Cache-Control": LIGHT_CACHE } });
      } catch (e) {
        // Image illisible par l'outil d'allègement : l'original est servi juste après
        if (e instanceof Missing) throw e;
      }
    }
    const data = await readFile(bucket, key);
    return new NextResponse(data, { headers: { ...NOSNIFF, "Content-Type": data.type || "application/octet-stream", "Cache-Control": variant ? LIGHT_CACHE : originalCache } });
  } catch (e) {
    if (e instanceof Missing) return new NextResponse(null, { status: 404 });
    logServerError(`image ${bucket}/${key}`, e);
    return new NextResponse(null, { status: 503, headers: { "Cache-Control": "no-store", "Retry-After": "2" } });
  }
}
