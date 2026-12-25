import { describe, expect, it } from "vitest";
import { callablePhone, firstCallScript, linkedinMessage, linkedinSearches } from "@/lib/linkedin-assist";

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
  it("numéro à appeler : format français, jamais surtaxé", () => {
    expect(callablePhone("+33 2 99 95 65 58")).toBe("02 99 95 65 58");
    expect(callablePhone("+33 6 82951941")).toBe("06 82 95 19 41");
    expect(callablePhone("08 92 12 34 56")).toBeNull();
    expect(callablePhone(null)).toBeNull();
  });
  it("phrase d'ouverture au téléphone : qui appelle, pour quoi, et la bonne personne", () => {
    expect(firstCallScript(from)).toBe("Bonjour, Ricardo Martin, de RC Services. Je vous ai écrit il y a quelques jours pour vous proposer nos services (nettoyage et propreté). Qui s'occupe de ce sujet chez vous ?");
    expect(firstCallScript({ person: null, company: "RC SERVICES", activity: null })).toMatch(/^Bonjour, RC Services\. Je vous ai écrit/);
  });
});
