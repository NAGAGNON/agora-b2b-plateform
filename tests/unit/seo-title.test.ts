import { describe, expect, it } from "vitest";
import { TITLE_MAX, seoTitle } from "@/lib/seo-title";

describe("titres pour Google", () => {
  it("garde tel quel un titre assez court", () => {
    expect(seoTitle("Appels d'offres en Bretagne 2026 : 412 marchés ouverts")).toBe("Appels d'offres en Bretagne 2026 : 412 marchés ouverts");
  });

  it("raccourcit sans perdre le sujet, le nombre ni la date quand c'est possible", () => {
    expect(seoTitle("Cybersécurité en France : 33 opportunités ouvertes en décembre 2026")).toBe("Cybersécurité en France : 33 offres ouvertes en décembre 2026");
    expect(seoTitle("Espaces verts et paysage en France : 382 opportunités ouvertes en décembre 2026")).toBe("Espaces verts et paysage : 382 offres ouvertes en décembre 2026");
    expect(seoTitle("Union des Groupements d'Achats Publics : 27 marchés ouverts en novembre 2026")).toBe("Union des Groupements d'Achats Publics : 27 marchés ouverts");
  });

  it("ne laisse jamais de points de suspension ni de petit mot à la fin", () => {
    const long = [
      "Transport et logistique en Bouches-du-Rhône : 27 marchés publics ouverts en novembre 2026",
      "Devenir sous-traitant sur un marché public : trouver les entreprises qui gagnent",
      "Marchés publics de conseil aux entreprises en France, novembre 2026 : ce que demandent les acheteurs",
      "SA ERILIA, société à mission : analyse des marchés publics en France, octobre 2026",
      "Travaux publics et bâtiment dans le Rhône : analyse de marché d'octobre 2026",
      "Ingénierie et bureaux d'études à Paris : marchés publics en octobre 2026",
      "Appels d'offres électricité industrielle et automatisme en Provence-Alpes-Côte d'Azur",
    ];
    for (const t of long) {
      const s = seoTitle(t);
      expect(s.length, s).toBeLessThanOrEqual(TITLE_MAX);
      expect(s, s).not.toMatch(/…|[\s,;:.(–—-]$|\s(à|au|aux|de|des|du|en|et|la|le|les|pour|un|une|qui)$/i);
      expect(s.length, s).toBeGreaterThan(20);
    }
  });
});
