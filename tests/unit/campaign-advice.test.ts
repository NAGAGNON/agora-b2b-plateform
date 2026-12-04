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
