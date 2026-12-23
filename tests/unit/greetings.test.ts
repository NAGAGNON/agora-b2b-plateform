import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { christmasGreeting, newYearGreeting, renderGreeting } from "@/lib/email/greeting-template";
import { safeFirstName } from "@/lib/first-name";
import { giftState, greetingToday } from "@/lib/gifts-dates";
import { nameForText } from "@/lib/greetings-send";
import { isFeastDay, isWeekendPause } from "@/lib/weekend";

describe("vœux et cadeau", () => {
  it("les vœux partent le 25 décembre à minuit (Paris), jamais la veille ni le lendemain", () => {
    expect(greetingToday(new Date("2026-12-24T22:59:00Z"))).toBeNull();
    expect(greetingToday(new Date("2026-12-24T23:00:00Z"))).toBe("noel");
    expect(greetingToday(new Date("2026-12-25T22:59:00Z"))).toBe("noel");
    expect(greetingToday(new Date("2026-12-25T23:00:00Z"))).toBeNull();
    expect(greetingToday(new Date("2027-12-25T10:00:00Z"))).toBeNull();
    expect(greetingToday(new Date("2026-12-31T22:59:00Z"))).toBeNull();
    expect(greetingToday(new Date("2026-12-31T23:00:00Z"))).toBe("nouvel-an");
    expect(greetingToday(new Date("2027-01-01T23:00:00Z"))).toBeNull();
  });

  it("le cadeau s'ouvre du 25 décembre au 14 janvier inclus, veille du lancement payant", () => {
    expect(giftState("noel", new Date("2026-12-24T12:00:00Z"))).toBe("SOON");
    expect(giftState("noel", new Date("2026-12-24T23:05:00Z"))).toBe("OPEN");
    expect(giftState("noel", new Date("2027-01-14T20:00:00Z"))).toBe("OPEN");
    expect(giftState("noel", new Date("2027-01-14T23:05:00Z"))).toBe("OVER");
  });

  it("alertes et relances attendent les 25 décembre et 1er janvier", () => {
    expect(isFeastDay(new Date("2026-12-25T04:00:00Z"))).toBe(true);
    expect(isWeekendPause(new Date("2027-01-01T04:00:00Z"))).toBe(true);
    expect(isWeekendPause(new Date("2026-12-24T04:00:00Z"))).toBe(false);
  });

  it("prénom seulement quand il est certain", () => {
    expect(safeFirstName("VIAUD Cedric")).toBe("Cedric");
    expect(safeFirstName("Jean-Luc MARTIN")).toBe("Jean-Luc");
    expect(safeFirstName("Atmaca Melik")).toBeNull();
    expect(safeFirstName("POWERCLEAN")).toBeNull();
    expect(safeFirstName("contact@exemple.fr")).toBeNull();
  });

  it("nom d'entreprise utilisable dans une phrase", () => {
    expect(nameForText("RC Services")).toBe("RC Services");
    for (const n of ["ck", "auto entrepreneur", "En creation", "Partenaire direct", "Nlour Clean42 Micro entreprises de nettoyage"]) expect(nameForText(n)).toBeNull();
  });

  it("nouvel an : des vœux et les marchés ouverts, aucun cadeau ni rien d'offert", () => {
    const trade = { slug: "nettoyage-proprete", label: "Nettoyage et propreté" };
    const mine = newYearGreeting({ firstName: "Ricardo", company: "RC Services", hasCampaign: true }, { count: 304, trade });
    expect(mine.subject).toBe("Bonne année 2027, Ricardo");
    expect(mine.gift.title).toBe("304 marchés publics ouverts dans votre\u00a0métier");
    expect(mine.cta.path).toBe("/opportunites?type=PUBLIC_TENDER&secteur=nettoyage-proprete");
    const other = newYearGreeting({ firstName: null, company: null, hasCampaign: false }, { count: 7358, trade: null });
    expect(other.gift.title).toBe("7\u00a0358 marchés publics ouverts en France");
    for (const g of [mine, other]) {
      const { html, text } = renderGreeting(g, "https://www.linkprob2b.com");
      expect(text).not.toMatch(/cadeau|offert|gratuit|moitié prix|undefined|null/i);
      expect(html).toContain("/opportunites?type=PUBLIC_TENDER");
    }
  });

  it("un seul bouton vers le cadeau, sans texte vide ni balise venue du nom", () => {
    for (const p of [
      { firstName: null, company: null, hasCampaign: false },
      { firstName: "Ricardo", company: "RC <b>Services", hasCampaign: true },
    ]) {
      const { html, text } = renderGreeting(christmasGreeting(p), "https://www.linkprob2b.com");
      expect(text).toContain("https://www.linkprob2b.com/cadeau");
      expect(html.match(/linkprob2b\.com\/cadeau/g)!.length).toBeGreaterThan(0);
      expect(html + text).not.toMatch(/undefined|null/);
      expect(html).not.toContain("<b>Services");
    }
    expect(christmasGreeting({ firstName: null, company: "X", hasCampaign: true }).gift.title).toBe("Votre prochaine campagne à moitié prix");
    // Rien d'offert après le lancement payant du 15 janvier
    for (const hasCampaign of [true, false]) expect(JSON.stringify(christmasGreeting({ firstName: null, company: null, hasCampaign }))).not.toMatch(/février|31 janvier/);
  });
});
