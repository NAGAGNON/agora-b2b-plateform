import { describe, expect, it } from "vitest";
import { buyerAdvice, suggestedAd } from "@/lib/campaign-advice";

describe("conseils de campagne", () => {
  it("conseille les acheteurs du nettoyage, pas les concurrents", () => {
    expect(buyerAdvice("nettoyage-proprete")?.sectors).not.toContain("nettoyage-proprete");
  });
  it("propose une annonce à partir de la fiche seule, sans rien inventer", () => {
    const ad = suggestedAd({ company: "ACME", city: "Rennes", sectorLabel: "Nettoyage et propreté", tagline: null, description: "Entreprise familiale.", skills: ["vitrerie", "nettoyage de bureaux"], certifications: null, foundedYear: null, phone: null });
    expect(ad.text).toContain("ACME intervient à Rennes et alentours pour : vitrerie, nettoyage de bureaux.");
    expect(ad.text).not.toMatch(/48 ?h|garanti|gratuit/i);
    expect(ad.points[0]).toBe("Intervention à Rennes et alentours");
  });
});

import { whyLine } from "@/lib/email/outbox";
describe("veille : pourquoi ce marché est pour vous", () => {
  it("cite le métier et la zone qui correspondent vraiment", () => {
    expect(whyLine({ terms: ["vitrerie", "nettoyage des locaux"], department: "35", region: "Bretagne" }, "Nettoyage des locaux, vitreries", "35", "Bretagne")).toBe("Pour vous : votre métier « vitrerie » · votre département");
    expect(whyLine({ terms: ["vitrerie"], department: "35", region: null }, "Travaux de voirie", "56", "Bretagne")).toBeNull();
  });
});
