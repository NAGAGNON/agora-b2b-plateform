import { describe, expect, it } from "vitest";
import { emptyPrice, engagementDocument, engagementMissing, priceTotals, quoteDocument, quoteMissing } from "@/lib/price-docs";

const party = { company: { name: "Exemple SARL", siret: "12345678900011", city: "Lyon", signatory_name: "Jeanne Martin", signatory_role: "Gérante" }, tender: { title: "Entretien des espaces verts", buyer: "Commune exemple", reference: "26-01" } };

describe("devis et acte d'engagement", () => {
  it("calcule les totaux à la française", () => {
    const d = { ...emptyPrice("Lyon"), lines: [{ label: "Tonte", qty: "2", unit: "passage", price: "1 250,50" }, { label: "Taille", qty: "1", unit: "forfait", price: "500" }] };
    expect(priceTotals(d)).toEqual({ ht: 3001, vat: 600.2, ttc: 3601.2 });
  });
  it("signale ce qui manque", () => {
    expect(quoteMissing(emptyPrice("Lyon"), party)).toContain("Au moins une prestation avec quantité et prix unitaire");
    expect(engagementMissing({ ...emptyPrice("Lyon"), lines: [{ label: "Tonte", qty: "1", unit: "", price: "10" }] }, party)).toEqual(["Votre IBAN (compte qui recevra les paiements)"]);
  });
  it("reprend l'entreprise, l'acheteur et l'objet, sans mention du site", () => {
    const d = { ...emptyPrice("Lyon"), iban: "FR76 0000", lines: [{ label: "Tonte <b>", qty: "1", unit: "", price: "10" }] };
    for (const html of [quoteDocument(d, party, null), engagementDocument(d, party, null)]) {
      expect(html).toContain("Exemple SARL");
      expect(html).toContain("Commune exemple");
      expect(html).toContain("Entretien des espaces verts");
      expect(html).not.toMatch(/linkpro/i);
    }
    expect(quoteDocument(d, party, null)).toContain("Tonte &lt;b&gt;");
  });
});
