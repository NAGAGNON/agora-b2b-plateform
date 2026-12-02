import { describe, expect, it } from "vitest";
import { dc1Document, dc2Document, type DcCompany, type DcTender } from "@/lib/dc-forms";
import { depositDocuments } from "@/lib/deposit-platforms";

const base: DcCompany = { name: "Démo SARL", siren: "123456789", city: "Versailles", postal_code: "78000", email: "a@b.fr", phone: null, employees: null, references: null, certifications: [] };
const tender: DcTender = { title: "Entretien", buyer: "Ville de Plaisir", reference: "26-1", lots: ["Lot 1 : eau", "Lot 2 : pluie"], deadline: null };

describe("DC1 / DC2 remplis sur le site", () => {
  it("sans saisie : des cases « À compléter », rien d'inventé", () => {
    const h = dc2Document(base, tender);
    expect(h).toContain("[À compléter : numéro et rue]");
    expect(h).toContain("[À compléter : montant HT]");
    expect(h).not.toContain("FFF7D6");
  });
  it("avec saisie et signature : document complet", () => {
    const c: DcCompany = { ...base, phone: "01 02 03 04 05", street: "3 rue de la Paix", siret: "12345678900012", legal_form: "SARL", revenue: ["200 000 €", "180 000 €", "150 000 €"], employees: "5", references: "Mairie X, 2025, 20 000 €", certifications: ["Qualibat"], signatory_name: "Jean Martin", signatory_role: "Gérant" };
    const sign = { lots: ["Lot 1 : eau"], place: "Versailles", date: "2 décembre 2026", signature: "data:image/png;base64,iVBORw0KGgo=" };
    const d1 = dc1Document(c, tender, sign);
    const d2 = dc2Document(c, tender, sign);
    for (const h of [d1, d2]) expect(h).not.toContain("À compléter");
    expect(d1).toContain("Lot 1 : eau");
    expect(d1).toContain('<img src="data:image/png;base64,iVBORw0KGgo="');
    expect(d2).toContain("12345678900012");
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
    expect(d[0].action).toBe("dc1");
  });
});
