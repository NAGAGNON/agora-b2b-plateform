import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({}) }));
vi.mock("@/lib/email/flush", () => ({ flushEmailsAfterResponse: () => {} }));

const { dueStep, founderEmail } = await import("@/lib/billing/founder-emails");
const { founderOpen, isFounder, seatsLeft, daysLeft, FOUNDER_PRICE_HT } = await import("@/lib/billing/founder");

const DAY = 86_400_000;
const t0 = Date.parse("2026-12-01T09:00:00Z");
const offer = { enabled: true, launchedAt: new Date(t0).toISOString(), endsAt: new Date(t0 + 37 * DAY).toISOString(), seats: 30 };
const off = { enabled: false, launchedAt: null, endsAt: null, seats: 30 };
const ctx = (over: Partial<Parameters<typeof founderEmail>[1]> = {}) => ({ firstName: "Camille", hasCompany: true, seatsLeft: 12, offer, ...over });

describe("offre de lancement", () => {
  it("moitié prix de Pro", () => expect(FOUNDER_PRICE_HT).toBe(14.5));

  it("inactive tant qu'elle n'est pas lancée, terminée après la date de fin", () => {
    expect(founderOpen(off)).toBe(false);
    expect(founderOpen(offer, t0 + DAY)).toBe(true);
    expect(founderOpen(offer, t0 + 38 * DAY)).toBe(false);
    expect(dueStep(off, t0)).toBeNull();
  });

  it("membres fondateurs : comptes créés avant le lancement", () => {
    expect(isFounder(offer, new Date(t0 - DAY).toISOString())).toBe(true);
    expect(isFounder(offer, new Date(t0 + DAY).toISOString())).toBe(false);
  });

  it("places restantes et jours d'essai restants", () => {
    expect(seatsLeft(offer, 7)).toBe(23);
    expect(seatsLeft(offer, 40)).toBe(0);
    expect(daysLeft(new Date(t0 + 2.5 * DAY).toISOString(), t0)).toBe(3);
    expect(daysLeft(null, t0)).toBe(0);
  });

  it("deux e-mails au plus : l'annonce, puis le dernier rappel", () => {
    expect(dueStep(offer, t0 + 3_600_000)).toBe("ANNONCE");
    expect(dueStep(offer, t0 + 8 * DAY)).toBe("ANNONCE");
    expect(dueStep(offer, t0 + 36 * DAY)).toBe("DERNIER");
    expect(dueStep(offer, t0 + 38 * DAY)).toBeNull();
  });

  it("e-mails courts : prix fondateur, places, garantie ; aucun essai promis à qui a déjà eu le gratuit", () => {
    const a = founderEmail("ANNONCE", ctx());
    expect(a.subject).toBe("Camille, votre tarif fondateur : Pro à moitié prix");
    expect(a.price).toEqual({ now: "14,50 € HT/mois", before: "29 €", detail: "les 3 premiers mois · 12 places restantes" });
    expect(a.benefits).toHaveLength(4);
    expect(a.foot).toBe("Sans engagement · arrêt en un clic · remboursé sous 30 jours si besoin");
    expect(a.intro).toContain("avant le 7 janvier");
    const all = JSON.stringify([a, founderEmail("ANNONCE", ctx({ hasCompany: false })), founderEmail("DERNIER", ctx())]);
    expect(all).not.toMatch(/\bIA\b|intelligence artificielle|robot/i);
    expect(all).not.toMatch(/essai|vous est offert/i);
    expect(founderEmail("ANNONCE", ctx({ hasCompany: false })).intro).toContain("votre fiche entreprise");
    expect(founderEmail("DERNIER", ctx()).subject).toContain("7 janvier");
    expect(founderEmail("DERNIER", ctx({ seatsLeft: 1 })).price.detail).toBe("les 3 premiers mois · 1 place restante");
  });
});

describe("e-mails de lancement personnalisés", () => {
  const profile = { level: "CHAUD" as const, views: 141, sources: 22, favorites: 2, sector: "Informatique", openInSector: 602 };
  it("reprend l'activité réelle du membre et son métier", () => {
    const m = founderEmail("ANNONCE", ctx({ profile }));
    expect(m.subject).toContain("602 marchés informatique");
    expect(m.kicker).toContain("plus actifs");
    expect(m.intro).toContain("consulté 141 marchés informatique, ouvert 22 avis officiels et mis 2 offres de côté");
    expect(m.benefits.some((b) => b.includes("2 offres repérées"))).toBe(true);
    expect(m.benefits.length).toBeLessThanOrEqual(4);
  });
  it("membre pionnier : tarif fondateur réservé, pas de nouvel essai annoncé", () => {
    const m = founderEmail("ANNONCE", ctx({ profile: { ...profile, pioneerUntil: new Date(Date.now() + 60 * 86_400_000).toISOString() } }));
    expect(m.title).toContain("réservé");
    // Décision du 26/12 : le Pro promis s'arrête au lancement, et l'e-mail le dit clairement
    expect(m.intro).toContain("Il s'arrêtera finalement à l'ouverture des offres payantes");
    expect(m.intro).not.toContain("continue jusqu'au");
  });
  it("membre inactif : e-mail standard", () => {
    const m = founderEmail("ANNONCE", ctx({ profile: null }));
    expect(m.intro).not.toContain("Depuis votre inscription");
  });
});
