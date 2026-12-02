import { describe, expect, it } from "vitest";
import { depositDocuments, depositPlatform } from "@/lib/deposit-platforms";

describe("guide de dépôt", () => {
  it("reconnaît le site de dépôt de l'acheteur", () => {
    expect(depositPlatform("https://ville-plaisir.e-marchespublics.com/pack/annonce_1.html").key).toBe("dematis");
    expect(depositPlatform("https://www.marches-publics.gouv.fr/?page=x").key).toBe("place");
    expect(depositPlatform("https://exemple.fr/x").key).toBe("generic");
    expect(depositPlatform(null).key).toBe("generic");
    expect(depositPlatform("pas une url").key).toBe("generic");
  });
  it("liste les pièces de l'annonce, sinon les pièces habituelles", () => {
    const d = depositDocuments(["Extrait Kbis", " "]);
    expect(d.map((x) => x.action)).toEqual(["dc2", "dc1", undefined]);
    expect(d[2].what).toContain("infogreffe");
    expect(depositDocuments([]).some((x) => x.action === "memoir")).toBe(true);
  });
});
