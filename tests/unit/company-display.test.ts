import { describe, expect, it } from "vitest";
import { cleanItems, cleanTagline, cleanText, companyFacts, peopleLabel, placeLabel, profileProgress, withoutContacts } from "@/lib/company-display";
import { parseCompanyFilters, parsePlace } from "@/lib/search-params";

describe("fiche entreprise : mise en forme des informations déclarées", () => {
  it("compétences collées d'un bloc : morceaux de phrase et signes retirés, prestations gardées", () => {
    expect(
      cleanItems([
        "Smile Informatique est une entreprise spécialisée dans le dé",
        "la réparation et la maintenance informatique à Strasbourg et",
        "les professionnels",
        "Nos principales compétences et prestations :",
        "Dépannage informatique : diagnostic et résolution de pannes",
        "Réparation informatique : remplacement d'écrans",
        "claviers",
        "batteries et composants défectueux.",
        "Diagnostic gratuit.",
      ]),
    ).toEqual(["Dépannage informatique", "Réparation informatique", "Diagnostic gratuit"]);
    expect(cleanItems(["# Compétences et prestations", "NETTOYAGE DES VITRES", "* Lavage des vitres.", "* Lavage des vitres.", "- Refonte de sites", "IRVE", "RGE"])).toEqual(["Nettoyage des vitres", "Lavage des vitres", "Refonte de sites", "IRVE", "RGE"]);
  });
  it("compétences bien saisies : toutes gardées, même longues ou en minuscules", () => {
    expect(cleanItems(["Usinage", "tournage XXL en CNC", "nettoyage de vitreries et vitrines commerciales accessibles", "Titulaire du PCSL – Personne Compétente en Sécurité Laser"])).toEqual([
      "Usinage",
      "Tournage XXL en CNC",
      "Nettoyage de vitreries et vitrines commerciales accessibles",
      "Titulaire du PCSL – Personne Compétente en Sécurité Laser",
    ]);
    expect(cleanItems(null)).toEqual([]);
  });
  it("présentation et accroche", () => {
    expect(cleanText("**YOMKAR – Conseil**\r\n\r\n\r\n## Services\r\n- Paie\r\n* Devis")).toBe("YOMKAR – Conseil\n\nServices\n• Paie\n• Devis");
    expect(cleanTagline("usinage bois complexes.")).toBe("Usinage bois complexes");
    expect(cleanTagline(`${"Le nettoyage au service de vos locaux, partout en France et toute l'année. "}${"Prestige vous accompagne ".repeat(4)}`.slice(0, 160))).toBe("Le nettoyage au service de vos locaux, partout en France et toute l'année");
    expect(withoutContacts("Bonjour\nContact : a.b@exemple.fr\nTél. 06 12 34 56 78\nDepuis 2009")).toBe("Bonjour\nDepuis 2009");
  });
  it("ville, effectif et chiffres : rien d'inventé", () => {
    expect(placeLabel("LOCMARIAQUER", "56")).toBe("Locmariaquer (56)");
    expect(placeLabel("Pusignan - 69330", "69")).toBe("Pusignan (69)");
    expect(placeLabel("pontpierre", null)).toBe("Pontpierre");
    expect(["10_19", "1 salarié", "10 a 20 salaries", "beaucoup", null].map(peopleLabel)).toEqual(["10 à 19", "1", "10 à 20", null, null]);
    expect(companyFacts({ foundedYear: 2026, employees: "1", photos: 1, certifications: 0 }, 2026)).toEqual([]);
    expect(companyFacts({ foundedYear: 2009, employees: "6", photos: 8, certifications: 3 }, 2026).map((f) => f.value)).toEqual(["17 ans", "6", "8", "3"]);
  });
  it("remplissage de la fiche : 100 % quand tout est là", () => {
    const all = { logo: true, photos: 3, tagline: true, description: true, skills: 2, certifications: 1, foundedYear: true, zone: true, phone: true, website: true };
    expect(profileProgress(all)).toEqual({ percent: 100, missing: [] });
    expect(profileProgress({ ...all, photos: 0, certifications: 0 })).toEqual({ percent: 75, missing: ["3 photos de vos réalisations", "vos certifications"] });
  });
  it("« Ville ou département » dans un seul champ", () => {
    expect(["Rennes, 35", "35", "35000", "Rennes", "20200", "Saint-Denis 974", "2a", ""].map(parsePlace)).toEqual([
      { city: "Rennes", department: "35" }, { department: "35" }, { department: "35" }, { city: "Rennes" }, { department: "2B" }, { city: "Saint-Denis", department: "974" }, { department: "2A" }, {},
    ]);
    expect(parseCompanyFilters({ ou: "Rennes, 35", voir: "certifiees" })).toMatchObject({ city: "Rennes", department: "35", show: "certifiees" });
    expect(parseCompanyFilters({ ou: "Rennes, 35", departement: "56", voir: "autre" })).toMatchObject({ department: "56", show: undefined });
  });
});
