import { describe, expect, it } from "vitest";
import { previewUsed } from "@/lib/preview-offer";

const A = "d7acf7df-2c6d-499f-a2e8-6f5f347e82a3";
const B = "4f344d07-9849-4856-9e6c-aa328f1159b9";

describe("une seule offre en aperçu sans compte", () => {
  it("première offre : aperçu ; la même offre reste lisible ; une autre demande un compte", () => {
    expect(previewUsed(undefined, A)).toBe(false);
    expect(previewUsed(A, A)).toBe(false);
    expect(previewUsed(A.toUpperCase(), A)).toBe(false);
    expect(previewUsed(A, B)).toBe(true);
  });
  it("valeur abîmée : ignorée", () => {
    expect(previewUsed("", B)).toBe(false);
    expect(previewUsed("n'importe quoi", B)).toBe(false);
  });
});
