import { describe, expect, it } from "vitest";
import { DAILY_OPTIONS, DURATION_OPTIONS, FEATURED_OPTIONS, FORMULAS, adIssues, boostPrice, campaignEstimate } from "@/lib/visibility";
import { renderCompanyPresentationEmail } from "@/lib/outreach/email";

describe("campagnes de visibilité", () => {
  it("les 3 formules (20, 50, 100 / jour) sont des choix valides et gardent leurs prix (149, 399, 649 € HT)", () => {
    for (const f of FORMULAS) {
      expect(DAILY_OPTIONS).toContain(f.daily);
      expect(DURATION_OPTIONS).toContain(f.duration);
      expect(FEATURED_OPTIONS).toContain(f.featured);
    }
    expect(FORMULAS.map((f) => boostPrice(f.daily, f.featured, f.duration))).toEqual([149, 399, 649]);
  });

  it("annonce : pas de lien, de coordonnées, de majuscules ni de promesse invérifiable", () => {
    const ok = { title: "Maintenance de chaudières à Brest", points: ["Intervention sous 48 h", "Certifié RGE"], text: "Entreprise familiale depuis 2009." };
    expect(adIssues(ok)).toEqual([]);
    expect(adIssues({ ...ok, text: "Voir www.exemple.fr" })).toHaveLength(1);
    expect(adIssues({ ...ok, text: "Appelez le 06 12 34 56 78" })).toHaveLength(1);
    expect(adIssues({ ...ok, text: "contact@exemple.fr" }).join(" ")).toMatch(/adresse e-mail/);
    expect(adIssues({ ...ok, title: "LE MEILLEUR SERVICE DE TOUTE LA RÉGION" })).not.toEqual([]);
    expect(adIssues({ ...ok, points: ["Résultat garanti"] })).toHaveLength(1);
  });

  it("estimation : fourchette tirée des taux réels, rien sans données", () => {
    expect(campaignEstimate(140, null)).toBeNull();
    expect(campaignEstimate(1000, { visit: 0.05, reply: 0.01 })).toEqual({ visits: { low: 35, high: 65 }, replies: { low: 7, high: 13 } });
  });
  it("estimation : cachée quand elle annoncerait « 0 à 1 réponse »", () => {
    expect(campaignEstimate(200, { visit: 0.01, reply: 0.002 })).toBeNull();
    expect(campaignEstimate(1000, { visit: 0.01, reply: 0.002 })).toBeNull();
  });

  it("l'e-mail montre l'annonce validée (titre et points forts)", () => {
    const mail = renderCompanyPresentationEmail({
      companyName: "Acheteur SAS",
      subject: "Chauffage Breizh souhaite se présenter",
      presented: { name: "Chauffage Breizh", tagline: null, city: "Brest", activities: [], description: "Entreprise familiale.", url: "https://www.linkprob2b.com/entreprises/x", sectorSlug: null, headline: "Maintenance de chaudières à Brest", points: ["Intervention sous 48 h"] },
      unsubscribeUrl: "https://www.linkprob2b.com/u",
      siteUrl: "https://www.linkprob2b.com",
      notice: "r",
      dataSource: "d",
      sender: [],
    });
    expect(mail.html).toContain("maintenance de chaudières à Brest");
    expect(mail.html).toContain("intervention sous 48 h");
    expect(mail.text).toContain("En quelques mots : intervention sous 48 h.");
  });
});

describe("aide à la rédaction de l'annonce", () => {
  const fake = (text: string) => ({ messages: { create: async () => ({ content: [{ type: "text", text }] }) } }) as never;
  it("reprend la version proposée quand elle respecte les règles", async () => {
    const { improveAd } = await import("@/lib/campaign-ad-writer");
    const out = await improveAd({ title: "maintenance", points: [], text: "on fait de la maintenance de compresseurs" }, { company: "X", city: null, objective: "Trouver des clients" }, fake('{"title":"Maintenance de compresseurs","points":["Dépannage sur site"],"text":"Nous assurons la maintenance de vos compresseurs."}'));
    expect(out).toEqual({ title: "Maintenance de compresseurs", points: ["Dépannage sur site"], text: "Nous assurons la maintenance de vos compresseurs." });
  });
  it("refuse une version qui ajoute un lien ou une promesse", async () => {
    const { improveAd } = await import("@/lib/campaign-ad-writer");
    expect(await improveAd({ title: "Maintenance", points: [], text: "Compresseurs" }, { company: "X", city: null, objective: "" }, fake('{"title":"Maintenance garanti","points":[],"text":"Voir www.x.fr"}'))).toBeNull();
    expect(await improveAd({ title: "Maintenance", points: [], text: "Compresseurs" }, { company: "X", city: null, objective: "" }, fake("pas du json"))).toBeNull();
  });
});

describe("présentation coupée", () => {
  it("texte arrivé pile à la limite sans fin de phrase : signalé ; texte complet : accepté", async () => {
    const { adIssues, AD_LIMITS } = await import("@/lib/visibility");
    const cut = "Nettoyage de bureaux à Rennes. ".repeat(40).slice(0, AD_LIMITS.text);
    expect(adIssues({ title: "Nettoyage à Rennes", points: [], text: cut }).join(" ")).toContain("coupée");
    expect(adIssues({ title: "Nettoyage à Rennes", points: [], text: "Nettoyage de bureaux et de copropriétés à Rennes." })).toEqual([]);
    expect(AD_LIMITS.text).toBe(800);
  });

  it("séquence lemlist : premier message sans lien, relances avec le lien, désinscription bien visible", () => {
    const base = {
      companyName: "Acheteur SAS",
      subject: "Chauffage à Brest",
      presented: { name: "Chauffage Breizh", tagline: null, city: "Brest", activities: ["Chauffage"], description: null, url: "https://www.linkprob2b.com/api/outreach/c/t?p=1", sectorSlug: null, points: ["Intervention sous 48 h"] },
      displayUrl: "www.linkprob2b.com/entreprises/x",
      unsubscribeUrl: "https://www.linkprob2b.com/u",
      pixelUrl: "https://www.linkprob2b.com/pixel",
      siteUrl: "https://www.linkprob2b.com",
      notice: "r",
      dataSource: "d",
      sender: [],
    };
    const first = renderCompanyPresentationEmail(base);
    expect(first.subject).toBe("Chauffage à Brest");
    expect(first.html).not.toContain("<img");
    expect(first.html).not.toContain("<a href=\"https://www.linkprob2b.com/api");
    expect(first.text).toContain("répondez-moi simplement");
    expect(first.html).toContain("Pas intéressé ?");
    const second = renderCompanyPresentationEmail({ ...base, step: 2 });
    expect(second.subject).toBe("Re: Chauffage à Brest");
    expect(second.text).toContain("reviens vers vous");
    expect(second.html).toContain("www.linkprob2b.com/entreprises/x");
    expect(second.html).toContain("Pas intéressé ?");
    const answer = renderCompanyPresentationEmail({ ...base, step: 4 });
    expect(answer.text).toContain("Merci pour votre réponse");
    expect(answer.html).not.toContain("Pas intéressé");
    expect(answer.html).toContain("&nbsp;»");
    expect(answer.html).toContain("www.linkprob2b.com/entreprises/x");
    const third = renderCompanyPresentationEmail({ ...base, step: 3 });
    expect(third.text).toContain("mon dernier message");
    expect(third.text).toContain("Si un besoin se présente plus tard, vous pourrez toujours nous retrouver ici");
  });
});
