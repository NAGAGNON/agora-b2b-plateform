import { describe, expect, it } from "vitest";
import { domainCandidates, identityOnPage } from "@/lib/outreach/enrich";

describe("identityOnPage", () => {
  it("accepte le nom et le code postal sur la même page", () => {
    expect(identityOnPage("<title>Cabinet Martin Syndic</title><p>12 rue X, 35000 Rennes</p>", "CABINET MARTIN SYNDIC", "35000")).toBe(true);
  });
  it("refuse un homonyme d'une autre ville", () => {
    expect(identityOnPage("<p>Cabinet Martin Syndic, 69003 Lyon</p>", "CABINET MARTIN SYNDIC", "35000")).toBe(false);
  });
  it("refuse si un mot du nom manque", () => {
    expect(identityOnPage("<p>Cabinet Martin, 35000 Rennes</p>", "CABINET MARTIN SYNDIC", "35000")).toBe(false);
  });
  it("refuse sans code postal connu", () => {
    expect(identityOnPage("<p>Martin 35000</p>", "Martin", null)).toBe(false);
  });
});

describe("domainCandidates", () => {
  it("ajoute les préfixes usuels pour un nom court", () => {
    expect(domainCandidates("MARTIN")).toContain("cabinet-martin.fr");
  });
});
