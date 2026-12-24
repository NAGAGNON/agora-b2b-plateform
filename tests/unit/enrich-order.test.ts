import { describe, expect, it } from "vitest";
import { twoForOne } from "@/lib/outreach/pipeline";

describe("ordre de recherche des adresses", () => {
  it("deux entreprises pour les campagnes clients, une pour les titulaires de marchés", () => {
    expect(twoForOne(["c1", "c2", "c3"], ["t1", "t2", "t3"])).toEqual(["c1", "c2", "t1", "c3", "t2", "t3"]);
  });
  it("une liste vide n'arrête pas l'autre", () => {
    expect(twoForOne([], ["t1", "t2"])).toEqual(["t1", "t2"]);
    expect(twoForOne(["c1"], [])).toEqual(["c1"]);
  });
});
