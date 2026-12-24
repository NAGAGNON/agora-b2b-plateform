import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { atCity, buyerWithArticle, marketTitle, ownTrade, renderOwnEmail, type OwnStep } from "@/lib/outreach/own-email";
import { ownDaily, ownHold, ownNextDaily } from "@/lib/outreach/own-setting";
import { ownStopReason } from "@/lib/outreach/own";

const mail = (step: OwnStep, over = {}) =>
  renderOwnEmail({
    step,
    companyName: "SARL PROPRE ET NET",
    city: "LE MANS",
    naf: "81.21Z",
    market: { title: "Nettoyage des locaux communaux et de la vitrerie", buyer: "Commune de Vouvray (37)", deadline: "2027-01-28T11:00:00Z" },
    link: "https://www.linkprob2b.com/api/outreach/c/jeton?o=1",
    displayLink: "www.linkprob2b.com/opportunites",
    unsubscribeUrl: "https://www.linkprob2b.com/desinscription/jeton",
    dataSource: "Coordonnées professionnelles de votre entreprise : registre.",
    sender: ["LinkProB2B"],
    ...over,
  });
const body = (t: string) => t.split("\n--")[0];

describe("prospection de LinkProB2B : e-mails", () => {
  it("premier message : un vrai marché, aucun lien, une question simple", () => {
    const m = mail(1);
    expect(m.subject).toBe("Marché de nettoyage, commune de Vouvray");
    expect(body(m.text)).toContain("La commune de Vouvray cherche en ce moment une entreprise pour ce marché : « Nettoyage des locaux communaux et de la vitrerie ».");
    expect(body(m.text)).toContain("jusqu'au 28 janvier 2027");
    expect(body(m.text)).toContain("parce que vous travaillez dans le nettoyage et que vous êtes au Mans");
    expect(body(m.text)).not.toMatch(/https?:|www\./);
    expect(m.senderName).toBe("Guy-Roland | LinkProB2B");
  });
  it("relances et réponse : le lien, puis plus rien", () => {
    for (const s of [2, 3, 4] as const) expect(body(mail(s).text)).toContain("https://www.linkprob2b.com/api/outreach/c/jeton?o=1");
    expect(mail(2).subject).toMatch(/^Re: /);
    expect(body(mail(3).text)).toContain("mon dernier message");
    // Relances coupées : le premier message l'annonce, la réponse envoyée ensuite ne le dit pas
    expect(mail(1).text).toContain("le seul message que vous recevrez");
    expect(mail(4).text).not.toContain("le seul message");
  });
  it("ton humain : ni tiret long, ni prix, ni gratuité, ni mention de robot", () => {
    for (const s of [1, 2, 3, 4] as const) {
      expect(body(mail(s).text)).not.toMatch(/[–—]/);
      expect(body(mail(s).text)).not.toMatch(/gratuit|€|offert|\bIA\b|intelligence artificielle/i);
    }
  });
  it("sans ville ni métier connus : la phrase reste correcte", () => {
    expect(body(mail(1, { city: null, naf: null }).text)).toContain("J'ai pensé à l'entreprise Propre et Net.");
    expect(mail(1, { city: null, naf: null }).subject).toBe("Marché public, commune de Vouvray");
  });
  it("met en forme acheteur, ville, métier et intitulé", () => {
    expect(buyerWithArticle("COMMUNE DE HEM")).toBe("la commune de Hem");
    expect(buyerWithArticle("Université de Caen")).toBe("l'université de Caen");
    expect(buyerWithArticle("Conseil départemental du Val-d'Oise")).toBe("le conseil départemental du Val-d'Oise");
    expect(buyerWithArticle("Vendée Habitat")).toBe("Vendée Habitat");
    expect(buyerWithArticle("Conseil Departemental De La Creuse")).toBe("le conseil départemental de la Creuse");
    expect(buyerWithArticle("Ville d'ANNECY")).toBe("la ville d'Annecy");
    expect(buyerWithArticle("Commune D'Ambert")).toBe("la commune d'Ambert");
    expect(buyerWithArticle("CC Estuaire et Sillon")).toBe("la communauté de communes Estuaire et Sillon");
    expect(buyerWithArticle("Communauté d'Agglomération du Grand Sénonais")).toBe("la communauté d'agglomération du Grand Sénonais");
    expect(buyerWithArticle("SDIS du Gard (30)")).toBe("le SDIS du Gard");
    expect(buyerWithArticle("Commune de Saint-Cyr-l'Ecole")).toBe("la commune de Saint-Cyr-l'Ecole");
    expect(buyerWithArticle("Maire d'Amilly")).toBe("la mairie d'Amilly");
    expect(buyerWithArticle("Mairie De Boulogne Sur Mer")).toBe("la mairie de Boulogne sur Mer");
    expect(atCity("LES ULIS")).toBe("aux Ulis");
    expect(atCity("ST ETIENNE DE MONTLUC")).toBe("à Saint Etienne de Montluc");
    expect(atCity("MARSEILLE 15EME")).toBe("à Marseille");
    expect(ownTrade("43.22B")?.work).toBe("le chauffage et la climatisation");
    expect(marketTitle("Marché n° 2026AO08 - Prestations de déménagement.")).toBe("Prestations de déménagement");
    expect(marketTitle("Travaux d'isolation à l' école Daudet")).toBe("Travaux d'isolation à l'école Daudet");
    expect(marketTitle("Maintenance Cvc des bâtiments de la Ville d'ANNECY")).toBe("Maintenance CVC des bâtiments de la Ville d'Annecy");
    expect(buyerWithArticle("Habitat du Gard - Office Public de l'Habitat")).toBe("Habitat du Gard");
  });
});

describe("prospection de LinkProB2B : rythme et arrêt", () => {
  const on = { enabled: true, starts_on: "2027-01-04", daily: 30 };
  it("rien avant la date prévue, puis le rythme réglé, 300 au plus", () => {
    expect(ownDaily({}, "2027-01-04")).toBe(0);
    expect(ownDaily(on, "2027-01-03")).toBe(0);
    expect(ownDaily(on, "2027-01-04")).toBe(30);
    expect(ownDaily({ ...on, enabled: false }, "2027-01-05")).toBe(0);
    expect(ownDaily({ ...on, daily: 500 }, "2027-01-05")).toBe(300);
  });
  it("monte une étape à la fois, à partir de sa date, et seulement si les envois se passent très bien", () => {
    const s = { ...on, daily: 50, steps: [{ from: "2027-01-04", daily: 100 }, { from: "2027-01-11", daily: 200 }] };
    const stats = { contactees: 150, desinscrits: 0 };
    const good = { bounce: 0.006, complaint: 0.0002 };
    expect(ownNextDaily(s, stats, good, "2027-01-03")).toBeNull();
    expect(ownNextDaily(s, stats, good, "2027-01-12")).toBe(100);
    expect(ownNextDaily({ ...s, daily: 100 }, stats, good, "2027-01-08")).toBeNull();
    expect(ownNextDaily({ ...s, daily: 200 }, stats, good, "2027-01-20")).toBeNull();
    expect(ownNextDaily(s, stats, { ...good, bounce: 0.015 }, "2027-01-05")).toBeNull();
    expect(ownNextDaily(s, stats, { ...good, complaint: 0.0006 }, "2027-01-05")).toBeNull();
    expect(ownNextDaily(s, { contactees: 150, desinscrits: 2 }, good, "2027-01-05")).toBeNull();
    expect(ownNextDaily(s, { contactees: 40, desinscrits: 0 }, good, "2027-01-05")).toBeNull();
    expect(ownNextDaily(s, stats, null, "2027-01-05")).toBeNull();
    expect(ownHold(good)).toBe(false);
    expect(ownHold({ ...good, bounce: 0.025 })).toBe(true);
    expect(ownHold(null)).toBe(false);
  });
  it("s'arrête si ça dérange ou si ça ne sert à rien", () => {
    const s = { contactees: 300, anciennes: 300, inscrits: 3, desinscrits: 2 };
    expect(ownStopReason(s)).toBeNull();
    expect(ownStopReason({ ...s, desinscrits: 4 })).toContain("désinscriptions");
    expect(ownStopReason({ ...s, inscrits: 1 })).toContain("inscriptions");
    expect(ownStopReason({ ...s, inscrits: 0, anciennes: 120 })).toBeNull();
  });
});
