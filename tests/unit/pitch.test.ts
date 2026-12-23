import { describe, expect, it } from "vitest";
import { activitySentence, lowerFirst, pointText, tidyText } from "@/lib/outreach/pitch";

const say = (name: string, headline: string | null, extra: { tagline?: string; description?: string; activity?: string; pretty?: string } = {}) =>
  activitySentence({ names: [name, extra.pretty ?? name], headline, tagline: extra.tagline, description: extra.description, activity: extra.activity ?? null });

describe("texte des e-mails de campagne", () => {
  it("texte saisi sans accents ni apostrophes : remis en français", () => {
    expect(say("SAFETY VAL", "SAFETY VAL est une societe de securite privee specialisee dans l.evenementiel,la securite", { pretty: "Safety Val" })).toBe(
      "Nous sommes une société de sécurité privée spécialisée dans l'événementiel, la sécurité.",
    );
    expect(pointText("Certification : Autorisation d exercer delivre par le CNAPS")).toBe("certification : autorisation d'exercer délivrée par le CNAPS");
  });

  it("un sigle ou une marque garde ses capitales", () => {
    expect(pointText("PCSL")).toBe("PCSL");
    expect(lowerFirst("RGE et Qualifelec")).toBe("RGE et Qualifelec");
    expect(lowerFirst("WoodSpars")).toBe("WoodSpars");
    expect(lowerFirst("Intervention sous 48 h")).toBe("intervention sous 48 h");
  });

  it("texte coupé par la limite de saisie : seule la première phrase complète est gardée", () => {
    const cut = "Cleansy, votre interlocuteur unique pour tous vos besoins de nettoyage. Nous organisons, coordonnons et assurons le suivi de vos prestations grâce à notre résea";
    expect(say("Cleansy", null, { tagline: cut })).toBe("Nous pouvons être votre interlocuteur unique pour tous vos besoins de nettoyage.");
    const list = `SAFETY VAL est une societe de secirite privee specialisee dans l.evenementiel,la securite mobile,accueil securite en entreprise,gardiennage avec agent cynoph`;
    expect(say("SAFETY VAL", null, { tagline: list })).toBe("Nous sommes une société de sécurité privée spécialisée dans l'événementiel, la sécurité mobile, accueil sécurité en entreprise.");
  });

  it("slogan ou mot isolé : la phrase de présentation de la fiche, sinon le métier", () => {
    const description = "PRESTIGE CLEAN – L’excellence du nettoyage. Prestige Clean est une entreprise spécialisée dans le nettoyage et l’entretien, qui place la qualité au cœur de ses priorités. Suite.";
    expect(say("Prestige clean", null, { tagline: "Prestige Clean – L’excellence du nettoyage au service de vos locaux.", description })).toBe(
      "Nous sommes une entreprise spécialisée dans le nettoyage et l’entretien.",
    );
    expect(say("pay&co", null, { tagline: "social", description: "Pay&Co est un cabinet d'externalisation de la paie et de la gestion sociale basé au Mans. Suite." })).toBe(
      "Nous sommes un cabinet d'externalisation de la paie et de la gestion sociale basé au Mans.",
    );
    expect(say("X", null, { tagline: "social", activity: "conseil" })).toBe("Notre activité : conseil.");
    expect(say("X", null)).toBeNull();
  });

  it("formules courantes : phrases naturelles, sans tiret", () => {
    expect(say("RC Services", "RC Services – Nettoyage de bureaux et sous-traitance en Ille-et-Vilaine")).toBe("Notre activité : nettoyage de bureaux et sous-traitance en Ille-et-Vilaine.");
    expect(say("MTFibertech SAS", null, { pretty: "MTFibertech", tagline: "Expert en solutions télécoms, réseaux fibre optique   & informatique." })).toBe("Nous sommes experts en solutions télécoms, réseaux fibre optique & informatique.");
    expect(say("LaseRénov", null, { tagline: "LaseRénov : spécialiste du nettoyage laser, sans abrasif." })).toBe("Nous sommes spécialistes du nettoyage laser, sans abrasif.");
    expect(say("MAGILUX SERVICES", null, { tagline: "Entreprise spécialisée dans le nettoyage auprès des profesionnels" })).toBe("Nous sommes une entreprise spécialisée dans le nettoyage auprès des professionnels.");
    expect(say("WOODSPARS", "usinage bois complexes - tournage XXL")).toBe("Notre activité : usinage bois complexes, tournage XXL.");
  });

  it("un texte déjà correct n'est pas modifié", () => {
    for (const t of [
      "Transport routier de marchandises en France et en Île-de-France : solutions fiables, flexibles et réactives pour les professionnels.",
      "Nettoyage de bureaux, 1,5 t de matériel, l'équipe intervient à Saint-Malo.",
      "Conseil en gestion, assistance administrative et accompagnement opérationnel des entreprises.",
    ])
      expect(tidyText(t)).toBe(t);
  });
});
