import "server-only";
import sharp from "sharp";

/** Largeurs servies aux pages publiques (liste fermée : une adresse par taille, gardée en cache). */
export const PHOTO_WIDTHS = [640, 1280] as const;
export const LOGO_SIZE = 256;
const NAVY = { r: 11, g: 27, b: 52, alpha: 1 };

/** Photo de réalisation allégée (les originaux pèsent jusqu'à 1 Mo) : bon sens, bonne largeur, format web. */
export async function webPhoto(input: Buffer, width: (typeof PHOTO_WIDTHS)[number]): Promise<Buffer> {
  return sharp(input).autoOrient().resize({ width, withoutEnlargement: true }).webp({ quality: 78 }).toBuffer();
}

/** Logo transparent presque entièrement blanc : dessiné pour un fond sombre, il est invisible sur une page blanche. */
async function isWhiteOnTransparent(input: Buffer): Promise<boolean> {
  const { data } = await sharp(input).resize(48, 48, { fit: "inside" }).ensureAlpha().toColourspace("srgb").raw().toBuffer({ resolveWithObject: true });
  let drawn = 0;
  let white = 0;
  const pixels = data.length / 4;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 60) continue;
    drawn++;
    if (data[i] > 200 && data[i + 1] > 200 && data[i + 2] > 200) white++;
  }
  return drawn > 0 && drawn / pixels < 0.9 && white / drawn > 0.6;
}

/** Logo allégé pour les pages ; un logo blanc sur fond transparent reçoit un carré bleu nuit pour rester lisible. */
export async function webLogo(input: Buffer): Promise<Buffer> {
  if (await isWhiteOnTransparent(input)) {
    const inner = await sharp(input).resize(LOGO_SIZE - 40, LOGO_SIZE - 40, { fit: "inside" }).png().toBuffer();
    return sharp({ create: { width: LOGO_SIZE, height: LOGO_SIZE, channels: 4, background: NAVY } })
      .composite([{ input: inner, gravity: "centre" }])
      .webp({ quality: 90 })
      .toBuffer();
  }
  return sharp(input).autoOrient().resize(LOGO_SIZE, LOGO_SIZE, { fit: "inside", withoutEnlargement: true }).webp({ quality: 90 }).toBuffer();
}

/** Version allégée si possible, sinon le fichier d'origine : une image illisible par l'outil reste affichée. */
export async function lightImage(data: Blob, make: (b: Buffer) => Promise<Buffer>): Promise<{ body: BodyInit; type: string }> {
  try {
    return { body: new Uint8Array(await make(Buffer.from(await data.arrayBuffer()))), type: "image/webp" };
  } catch {
    return { body: data, type: data.type || "application/octet-stream" };
  }
}

/** Le chemin d'un fichier change à chaque envoi : la version allégée peut rester un mois en cache sur le réseau. */
export const LIGHT_CACHE = "public, max-age=86400, s-maxage=2592000, immutable";
