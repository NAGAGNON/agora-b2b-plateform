import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { presentationPreview, sentSubject, tailor, type PresentedCompany } from "@/lib/outreach/data";
import { atCity, buyerKind, freeQuote, ofService, reasonFor } from "@/lib/outreach/reason";
import { senderPerson } from "@/lib/outreach/sender-person";

const RC: PresentedCompany = {
  name: "RC Services", slug: "rc-services", city: "Rennes", person: "Ricardo Charlotin", sectorSlug: "nettoyage-proprete", activities: ["Nettoyage et propreté"],
  tagline: "RC Services – Nettoyage professionnel, bureaux, copropriétés, vitrerie et fin de chantier à Rennes et en Ille-et-Vilaine.",
  headline: "RC Services – Nettoyage professionnel, bureaux, copropriétés et chantiers à Rennes (35)",
  points: ["Prestations ponctuelles ou régulières"], freebie: "un devis gratuit",
  description: "Nettoyage de bureaux et locaux professionnels, parties communes, vitreries accessibles, remise en état après travaux, fin de chantier, logements Airbnb et locations de courte durée. Partenariats de sous-traitance.",
};
const mail = (p: PresentedCompany, name: string, naf: string | null, city: string | null) => presentationPreview(JSON.stringify(p), { name, naf, city });

describe("raison d'écrire à chaque entreprise", () => {
  it("un syndic, un gîte, un notaire et un constructeur reçoivent chacun leur question", () => {
    const [syndic] = mail(RC, "POIRIER SYNDIC", "68.32A", "RENNES");
    expect(syndic.subject).toBe("Entretien de vos immeubles");
    expect(syndic.text).toContain("Je vous écris parce que vous gérez des immeubles à Rennes.");
    expect(syndic.text).toContain("Nous proposons l'entretien des parties communes de copropriétés, de façon ponctuelle ou régulière.");
    expect(syndic.text).toContain("Je peux vous proposer un devis gratuit et sans engagement.");
    expect(syndic.text).not.toContain("jusque chez vous");
    expect(mail(RC, "Gîte du Port", "55.20Z", "SAINT-MALO")[0].text).toContain("Avez-vous déjà quelqu'un pour le ménage entre deux séjours ?");
    expect(mail(RC, "Gîte du Port", "55.20Z", "SAINT-MALO")[0].text).toContain("Nous nous déplaçons jusque chez vous.");
    const [concierge] = mail(RC, "Madame Conciergerie", "55.20Z", "Guichen");
    expect(concierge.text).toContain("vous gérez des locations de courte durée à Guichen.");
    expect(concierge.text).toContain("besoin de renfort pour le ménage entre deux séjours ?");
    expect(mail(RC, "Office Mabilais", "69.10Z", null)[0].text).toContain("Qui s'occupe du ménage de vos locaux aujourd'hui ?");
    expect(mail(RC, "Batisseurs", "41.20B", "Le Rheu")[0].text).toContain("vous menez des chantiers au Rheu.");
    expect(mail(RC, "Propre Net", "81.21Z", "Bruz")[0].text).toContain("sous-traiter une partie de vos contrats");
  });
  it("la relance reprend le sujet du premier e-mail", () => {
    const [first, second] = mail(RC, "POIRIER SYNDIC", "68.32A", "RENNES");
    expect(second.subject).toBe(`Re: ${first.subject}`);
    expect(second.text).toContain("Je reviens vers vous au sujet de l'entretien des parties communes de copropriétés");
  });
  it("une prestation que le client n'a pas écrite n'est jamais citée", () => {
    const only = { ...RC, headline: "Nettoyage de bureaux", tagline: null, points: [], description: null, freebie: null };
    expect(tailor(only, { name: "Gîte", naf: "55.20Z", city: null }).reason?.service).toBe("l'entretien de bureaux et de locaux professionnels");
    expect(tailor(only, { name: "X", naf: "41.20B", city: null }).reason).toBeNull();
    expect(tailor(only, { name: "X", naf: "81.21Z", city: null }).reason).toBeNull();
    expect(mail(only, "X", "41.20B", null)[0].text).toContain("Je me permets de vous contacter");
    expect(mail(only, "Notaire", "69.10Z", null)[0].text).not.toContain("devis");
  });
  it("fiche vide : seulement le métier déclaré, et la question", () => {
    const empty = { ...RC, headline: null, tagline: null, points: [], description: null, freebie: null };
    const r = tailor(empty, { name: "X", naf: "69.10Z", city: "Nice" }).reason!;
    expect(r.service).toBe("des services de nettoyage");
    expect(tailor(empty, { name: "X", naf: "81.21Z", city: null }).reason).toBeNull();
  });
  it("activité inconnue ou métier non prévu : rédaction générale", () => {
    expect(reasonFor({ sector: "nettoyage-proprete", texts: ["nettoyage de bureaux"], naf: null, city: null })).toBeNull();
    expect(reasonFor({ sector: "conseil", texts: ["conseil"], naf: "69.10Z", city: null })).toBeNull();
    expect(reasonFor({ sector: "services-aux-entreprises", texts: ["Nettoyage de bureaux"], naf: "69.10Z", city: null })?.subject).toBe("Le ménage de vos locaux");
  });
  it("tous les objets sont courts et compatibles avec la reprise en relance", () => {
    for (const naf of ["68.32A", "68.31Z", "55.20Z", "56.10A", "47.71Z", "86.21Z", "69.10Z", "71.11Z", "41.20B", "43.22A", "81.21Z"]) {
      const [m] = mail(RC, "Test", naf, "Vitré");
      expect(m.subject.length).toBeLessThan(40);
      expect(m.subject).not.toContain(" pour ");
      expect(m.text.split("\n--")[0].split(/\s+/).length).toBeLessThan(115);
      expect(m.text).not.toMatch(/undefined|null| {2,}/);
    }
  });
  it("objet gardé seulement pour les relances des nouveaux e-mails", () => {
    const rec = (subject: string, sequence_step: number) => ({ recipient: { subject, sequence_step } }) as Parameters<typeof sentSubject>[0];
    expect(sentSubject(rec("RC Services pour Dupont", 2))).toBeNull();
    expect(sentSubject(rec("Entretien de vos immeubles", 2))).toBe("Entretien de vos immeubles");
    expect(sentSubject(rec("Entretien de vos immeubles", 1))).toBeNull();
  });
});

describe("petits accords", () => {
  it("ville, « de » et devis", () => {
    expect([atCity("Rennes"), atCity("Le Rheu"), atCity("Les Portes du Coglais"), atCity("La Mézière"), atCity(null)]).toEqual([" à Rennes", " au Rheu", " aux Portes du Coglais", " à La Mézière", ""]);
    expect([ofService("le ménage"), ofService("la remise"), ofService("des travaux"), ofService("l'entretien")]).toEqual(["du ménage", "de la remise", "des travaux", "de l'entretien"]);
    expect(freeQuote(["Devis gratuit et personnalisé"])).toBe("un devis gratuit");
    expect(freeQuote(["Devis sur demande", null])).toBeNull();
  });
  it("famille d'activité", () => {
    expect([buyerKind("68.31Z", "Cocoonr Conciergerie de locations de vacances"), buyerKind("68.31Z", "Hébergement touristique")]).toEqual(["conciergerie", "hebergement"]);
    expect([buyerKind("68.32A"), buyerKind("5520Z"), buyerKind("47.91A"), buyerKind("01.13Z"), buyerKind(null)]).toEqual(["syndic", "hebergement", null, null, null]);
  });
  it("le prénom avant le nom", () => {
    expect(senderPerson("charlotin ricardo", "RC Services")).toBe("Ricardo Charlotin");
    expect(senderPerson("Goujon Elodie", "X")).toBe("Elodie Goujon");
    expect(senderPerson("MISSAMOU Eric", "X")).toBe("Eric Missamou");
    expect(senderPerson("Philippe MULLER", "X")).toBe("Philippe Muller");
    expect(senderPerson("Vincent Thomas", "X")).toBe("Vincent Thomas");
    expect(senderPerson("Amin Sahlaoui", "X")).toBe("Amin Sahlaoui");
  });
});
