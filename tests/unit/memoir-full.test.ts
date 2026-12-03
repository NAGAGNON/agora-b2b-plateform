import { describe, expect, it } from "vitest";
import { MEMOIR_PARTS, assembleMemoir, cleanMemoirPart } from "@/lib/memoir-full";
import { memoirParts } from "@/lib/memoir-pdf";

describe("mémoire complet", () => {
  it("nettoie le markdown et force le titre numéroté", () => {
    const t = cleanMemoirPart("Voici :\n## 2. Moyens\n**2.1 Pilotage**\nTexte.\n| A | B |\n|---|---|\n| x | y |", 2, "Moyens humains");
    expect(t.startsWith("2. Moyens humains\n")).toBe(true);
    expect(t).not.toMatch(/\*\*|##|---/);
    const { blocks } = memoirParts(assembleMemoir("Objet", [t]));
    expect(blocks.map((b) => b.kind)).toEqual(["h1", "h2", "p", "table"]);
  });
  it("a 9 parties", () => expect(MEMOIR_PARTS).toHaveLength(9));
});
