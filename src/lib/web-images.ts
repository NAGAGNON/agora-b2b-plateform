import "server-only";
import sharp from "sharp";

/** Tailles servies aux pages publiques (liste fermée : une adresse par taille, gardée en cache). `card` : carte de l'annuaire. */
export const PHOTO_VARIANTS = [640, 1280, "card"] as const;
export type PhotoVariant = (typeof PHOTO_VARIANTS)[number];
const CARD = { width: 800, height: 400 };
export const LOGO_SIZE = 256;
const NAVY = { r: 11, g: 27, b: 52, alpha: 1 };

/** Photo de réalisation allégée (les originaux pèsent jusqu'à 1 Mo) : bon sens, bonne largeur, format web. */
export async function webPhoto(input: Buffer, variant: PhotoVariant): Promise<Buffer> {
  // Carte : recadrée comme à l'écran, une photo prise en hauteur pèse deux fois moins
  if (variant === "card") return sharp(input).autoOrient().resize({ ...CARD, fit: "cover", withoutEnlargement: true }).webp({ quality: 72 }).toBuffer();
  return sharp(input).autoOrient().resize({ width: variant, withoutEnlargement: true }).webp({ quality: 78 }).toBuffer();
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

/** Le chemin d'un fichier change à chaque envoi : la version allégée peut rester un mois en cache sur le réseau. */
export const LIGHT_CACHE = "public, max-age=86400, s-maxage=2592000, immutable";
