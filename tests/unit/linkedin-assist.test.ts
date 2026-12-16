import { describe, expect, it } from "vitest";
import { linkedinMessage, linkedinSearches } from "@/lib/linkedin-assist";

const from = { person: "Ricardo Martin", company: "RC SERVICES", activity: "Nettoyage et propreté", city: "RENNES", headline: "Nettoyage de bureaux et de copropriétés", points: ["Intervention sous 48 h"], offer: "Un devis gratuit", slug: "rc-services", siteUrl: "https://www.linkprob2b.com" };

describe("linkedin assisté", () => {
  it("invitation courte (limite LinkedIn de 300 caractères), personnelle, sans lien", () => {
    const m = linkedinMessage("INVITE", { company: "SARL DUPONT BATIMENT", city: "CESSON-SEVIGNE", contactName: "Paul Dupont" }, from);
    expect(m.length).toBeLessThanOrEqual(300);
    expect(m).toMatch(/^Bonjour Paul,/);
    expect(m).toContain("RC Services");
    expect(m).not.toMatch(/https?:/);
  });
  it("message après acceptation : proposition, offre et fiche", () => {
    const m = linkedinMessage("MESSAGE", { company: "Dupont Bâtiment", city: null, contactName: null }, from);
    expect(m).toContain("nettoyage de bureaux");
    expect(m).toContain("un devis gratuit");
    expect(m).toContain("https://www.linkprob2b.com/entreprises/rc-services");
  });
  it("recherches ouvertes chez le client, nom propre", () => {
    const s = linkedinSearches("SARL DUPONT BATIMENT", "RENNES", null);
    expect(s.searchCompanyUrl).toContain(encodeURIComponent("Dupont Batiment"));
    expect(decodeURIComponent(s.searchWebUrl)).toContain("site:linkedin.com/in");
  });
});
