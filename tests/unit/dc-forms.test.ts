import { describe, expect, it } from "vitest";
import { dc1Document, dc2Document, dcMissing, type DcCompany, type DcTender } from "@/lib/dc-forms";
import { depositDocuments } from "@/lib/deposit-platforms";

const base: DcCompany = { name: "Démo SARL", siren: "123456789", city: "Versailles", postal_code: "78000", email: "a@b.fr", phone: null, employees: null, references: null, certifications: [] };
const full: DcCompany = { ...base, phone: "01 02 03 04 05", street: "3 rue de la Paix", siret: "12345678900012", legal_form: "SARL", revenue: ["200 000 €", "180 000 €", "150 000 €"], employees: "5", references: "Mairie X, 2025, 20 000 €", certifications: ["Qualibat"], signatory_name: "Jean Martin", signatory_role: "Gérant", is_sme: "oui", last_fiscal_year: "2025", fiscal_year_end: "31/12" };
const tender: DcTender = { title: "Entretien", buyer: "Ville de Plaisir", reference: "26-1", lots: ["Lot 1 : eau", "Lot 2 : pluie"], deadline: null };

describe("DC1 / DC2 conformes au modèle officiel", () => {
  it("liste ce qui manque avant de permettre le téléchargement", () => {
    expect(dcMissing(base, tender, {}, "dc1")).toEqual(expect.arrayContaining(["SIRET (14 chiffres)", "Le ou les lots pour lesquels vous candidatez"]));
    expect(dcMissing(base, tender, {}, "dc2")).toEqual(expect.arrayContaining(["Forme juridique", "Votre entreprise est-elle une PME (oui / non) ?"]));
    expect(dcMissing(base, tender, {}, "dc2")).toContain("Chiffre d'affaires du dernier exercice");
    expect(dcMissing(full, tender, { lots: ["Lot 1 : eau"] }, "dc1")).toEqual([]);
    expect(dcMissing(full, tender, {}, "dc2")).toEqual([]);
  });
  it("aucune mention du site dans le document remis à l'acheteur, rubriques officielles", () => {
    const sign = { lots: ["Lot 1 : eau"], place: "Versailles", date: "2 décembre 2026", signature: "data:image/png;base64,iVBORw0KGgo=" };
    const d1 = dc1Document(full, tender, sign);
    const d2 = dc2Document(full, tender, sign);
    for (const h of [d1, d2]) {
      expect(h).not.toMatch(/linkpro/i);
      expect(h).not.toContain("À compléter");
    }
    for (const r of ["A - Identification de l&#39;acheteur", "C - Objet de la candidature", "F1 - Exclusions de la procédure", "G - Désignation du mandataire"]) expect(d1.replace(/'/g, "&#39;")).toContain(r);
    expect(d2).toContain("du 01/01/2025 au 31/12/2025");
    expect(d2).toContain("01/04/2019".length ? "21/11/2023" : "");
    expect(d1).toContain("L. 2141-1 à L. 2141-5");
    expect(d1).toContain("Lot 1 : eau");
    expect(d1).toContain('<img src="data:image/png;base64,iVBORw0KGgo="');
    expect(d2).toContain("12345678900012");
    expect(d2).toContain("F - Renseignements relatifs à la capacité économique et financière");
    expect(d1).toContain("À Versailles, le 2 décembre 2026");
  });
  it("initiales à la place du dessin, et refuse une image qui n'est pas un PNG", () => {
    const h = dc1Document(base, tender, { initials: "J.M.", signature: 'data:image/svg+xml,<svg onload="x">' });
    expect(h).toContain("J.M.");
    expect(h).not.toContain("svg");
  });
  it("si l'acheteur demande le DUME, pas de DC1/DC2 en plus", () => {
    const d = depositDocuments(["DUME (formulaire de candidature en ligne)", "Extrait Kbis"]);
    expect(d.map((x) => x.name)).toEqual(["DUME (formulaire de candidature en ligne)", "Extrait Kbis"]);
  });
});
