import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({}) }));
import { isRecapDay, nothingReason, renderVisibilityRecap } from "@/lib/visibility-report";

describe("bilan de campagne par e-mail (chaque soir en semaine)", () => {
  it("part du lundi au vendredi (heure de Paris)", () => {
    expect(isRecapDay(new Date("2026-11-23T11:00:00Z"))).toBe(true); // lundi
    expect(isRecapDay(new Date("2026-11-27T11:00:00Z"))).toBe(true); // vendredi
    expect(isRecapDay(new Date("2026-11-25T11:00:00Z"))).toBe(true); // mercredi
    expect(isRecapDay(new Date("2026-11-22T11:00:00Z"))).toBe(false); // dimanche
  });

  it("dit ce qui a été fait, avec les noms, et renvoie vers le suivi", () => {
    const report = { presented: [{ at: "2026-11-23T10:00:00Z", name: "Garage Martin", city: "Rennes", channel: "PROSPECT" as const, state: "read" as const }], read: 1, clicked: 0, messages: 0, followUps: [], introductions: 0, later: 0 };
    const m = renderVisibilityRecap({ company: "RC Services", days: 2, report, nothing: null, daysLeft: 10, url: "https://www.linkprob2b.com/dashboard/visibilite/x" });
    expect(m.subject).toBe("RC Services : 1 entreprise présentée");
    expect(m.html).toContain("Garage Martin · Rennes");
    expect(m.html).toContain("/dashboard/visibilite/x");
    expect(m.text).toContain("1 entreprise présentée");
  });

  it("rien n'est parti : on le dit et on explique pourquoi, sans rien inventer", () => {
    const none = renderVisibilityRecap({ company: "RC Services", days: 2, report: { presented: [], read: 0, clicked: 0, messages: 0, followUps: [], introductions: 0, later: 0 }, nothing: nothingReason({ ad_status: "REJECTED", ad_title: "x" }), daysLeft: 10, url: "u" });
    expect(none.text).not.toContain("Aucune présentation");
    expect(nothingReason({ ad_status: "APPROVED", ad_title: "x" })).toContain("ciblage");
  });

  it("met en avant les réponses, avec l'adresse pour répondre", () => {
    const report = { presented: [], read: 0, clicked: 1, messages: 1, followUps: [], introductions: 0, later: 0, replies: [{ name: "Cornier Gestion", city: "Rennes", email: "contact@cornier.fr", phone: null, viewedAt: "2026-12-10T10:00:00Z" }] };
    const m = renderVisibilityRecap({ company: "RC Services", days: 1, report: { ...report, presented: [{ at: "2026-12-10T09:00:00Z", name: "Cornier Gestion", city: "Rennes", channel: "PROSPECT" as const, state: "clicked" as const }] }, nothing: null, daysLeft: 5, url: "u" });
    expect(m.subject).toBe("RC Services : 1 entreprise vous a répondu");
    expect(m.html).toContain("mailto:contact@cornier.fr");
    expect(m.text).toContain("Vous ont répondu :");
    expect(m.html).toContain("Bonne nouvelle");
  });

  it("fiche ouverte : bonne nouvelle d'abord, qui contacter, aucun pourcentage", () => {
    const f = { name: "Atelier Nima", city: "Annecy", email: "contact@nima.fr", phone: null, viewedAt: "2026-12-17T10:00:00Z" };
    const presented = Array.from({ length: 459 }, (_, i) => ({ at: "2026-12-17T09:00:00Z", name: `E${i}`, city: "X", channel: "PROSPECT" as const, state: "read" as const }));
    const m = renderVisibilityRecap({ company: "LaseRénov", days: 13, report: { presented, read: 0, clicked: 1, messages: 0, followUps: [f], introductions: 0, later: 0 }, nothing: null, daysLeft: 2, url: "u" });
    expect(m.html).toContain("Bonne nouvelle, LaseRénov");
    expect(m.html.indexOf("contact@nima.fr")).toBeLessThan(m.html.indexOf("459 entreprises présentées"));
    expect(m.html).not.toMatch(/\d+,\d+ ?%/);
    expect(m.html).not.toContain("Mises en relation");
    expect(m.text).toContain("sûrement à vos services");
  });
});
