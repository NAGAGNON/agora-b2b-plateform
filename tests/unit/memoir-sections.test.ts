import { describe, expect, it } from "vitest";
import { replaceSection, splitSections } from "@/lib/memoir-sections";

const T = "MÉMOIRE TECHNIQUE\n\n1. Présentation\n\nNous sommes X.\n\n2. Moyens\n\n[À compléter : moyens]\n\n3. Références\n\nChantier A";

describe("memoir sections", () => {
  it("découpe les parties et compte les passages à compléter", () => {
    const s = splitSections(T);
    expect(s.map((x) => x.title)).toEqual(["1. Présentation", "2. Moyens", "3. Références"]);
    expect(s[1].todo).toBe(1);
    expect(s[0].todo).toBe(0);
  });
  it("remplace une partie sans toucher aux autres", () => {
    const out = replaceSection(T, "2. Moyens", "Deux agents et une autolaveuse.");
    expect(out).toContain("2. Moyens\n\nDeux agents et une autolaveuse.\n\n3. Références");
    expect(out).toContain("Nous sommes X.");
    expect(splitSections(out)[1].todo).toBe(0);
  });
});
