import { describe, expect, it } from "vitest";
import { keyboardOpen, staleShift } from "@/lib/viewport-shift";

const base = { innerHeight: 850, height: 850, offsetTop: 0, scale: 1, editing: false };

describe("boutons flottants et clavier du téléphone", () => {
  it("clavier ouvert seulement pendant une saisie, avec une zone visible réduite", () => {
    expect(keyboardOpen(base)).toBe(false);
    expect(keyboardOpen({ ...base, editing: true })).toBe(false); // clavier fermé sans quitter le champ (Android)
    expect(keyboardOpen({ ...base, editing: true, height: 520 })).toBe(true);
    expect(keyboardOpen({ ...base, editing: true, height: 425, scale: 2 })).toBe(false); // zoom, pas de clavier
  });

  it("rattrape le décalage resté après la fermeture du clavier, jamais pendant une saisie ou un zoom", () => {
    expect(staleShift(base)).toBe(0);
    expect(staleShift({ ...base, offsetTop: 327 })).toBe(327);
    expect(staleShift({ ...base, offsetTop: 327, editing: true })).toBe(0);
    expect(staleShift({ ...base, offsetTop: 120, scale: 1.5 })).toBe(0);
    expect(staleShift({ ...base, offsetTop: 4 })).toBe(0);
    expect(staleShift({ ...base, offsetTop: 2000 })).toBe(510);
  });
});
