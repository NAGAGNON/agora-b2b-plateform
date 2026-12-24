import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { webLogo, webPhoto } from "@/lib/web-images";

const png = (r: number, g: number, b: number, alpha: number, w = 200, h = 40) =>
  sharp({ create: { width: w, height: h, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite([{ input: { create: { width: Math.round(w / 2), height: h, channels: 4, background: { r, g, b, alpha } } }, gravity: "centre" }])
    .png()
    .toBuffer();
const corner = async (b: Buffer) => [...(await sharp(b).ensureAlpha().raw().toBuffer()).subarray(0, 4)];

describe("images des pages publiques", () => {
  it("logo blanc sur fond transparent : posé sur un carré bleu nuit ; logo coloré : fond laissé tel quel", async () => {
    const white = await webLogo(await png(255, 255, 255, 1));
    expect(await sharp(white).metadata()).toMatchObject({ format: "webp", width: 256, height: 256 });
    const [r, g, b, a] = await corner(white);
    expect(a).toBe(255);
    expect(Math.max(r, g, b)).toBeLessThan(80);
    const red = await webLogo(await png(200, 20, 20, 1));
    expect(await sharp(red).metadata()).toMatchObject({ format: "webp", width: 200, height: 40 });
    expect((await corner(red))[3]).toBe(0);
  });
  it("photo : réduite à la largeur demandée, jamais agrandie", async () => {
    const big = await sharp({ create: { width: 3000, height: 2000, channels: 3, background: "#888" } }).jpeg().toBuffer();
    expect(await sharp(await webPhoto(big, 640)).metadata()).toMatchObject({ format: "webp", width: 640, height: 427 });
    const small = await sharp({ create: { width: 300, height: 200, channels: 3, background: "#888" } }).jpeg().toBuffer();
    expect((await sharp(await webPhoto(small, 1280)).metadata()).width).toBe(300);
  });
  it("carte de l'annuaire : photo en hauteur recadrée au format de la carte", async () => {
    const tall = await sharp({ create: { width: 1500, height: 2660, channels: 3, background: "#888" } }).jpeg().toBuffer();
    expect(await sharp(await webPhoto(tall, "card")).metadata()).toMatchObject({ format: "webp", width: 800, height: 400 });
  });
});
