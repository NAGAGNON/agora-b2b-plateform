import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({}) }));
import { alertSentence, isRecapTime, renderWeeklyRecap, weekStart, type WeeklyRecap } from "@/lib/weekly-recap";

const recap: WeeklyRecap = {
  firstName: "Ricardo",
  company: { name: "RC Services", logo: "https://www.linkprob2b.com/api/logos/x.png", sector: "nettoyage-proprete" },
  markets: [{ id: "a", title: "Nettoyage de l'ENS Rennes", deadline: "13 janvier", isNew: true }],
  alerts: { total: 3, added: ["Contrats nettoyage 35"] },
  campaigns: ["Votre campagne : 41 entreprises ont ouvert la fiche de RC Services."],
  reco: { title: "Ajoutez « X » à vos candidatures", text: "Vous avez consulté le marché « X ».", url: "/dashboard/candidatures/b", label: "b", cta: "Ajouter à mes candidatures" },
  unsubscribeUrl: "https://www.linkprob2b.com/api/point-semaine/desabonnement?jeton=t",
};

describe("point de la semaine", () => {
  it("vendredi à partir de 18 h (Paris) seulement", () => {
    expect(isRecapTime(new Date("2026-12-04T17:30:00Z"))).toBe(true); // vendredi 18 h 30 Paris
    expect(isRecapTime(new Date("2026-12-04T16:30:00Z"))).toBe(false); // vendredi 17 h 30
    expect(isRecapTime(new Date("2026-12-03T19:00:00Z"))).toBe(false); // jeudi
  });
  it("semaine identifiée par son lundi", () => {
    expect(weekStart(new Date("2026-12-04T18:00:00Z"))).toBe("2026-11-30");
  });
  it("rendu : logo, sections, bouton d'action, désinscription, aucun chiffre d'envoi", () => {
    const { html, text } = renderWeeklyRecap(recap, "https://www.linkprob2b.com");
    expect(html).toContain("Le point de la semaine");
    expect(html).toContain("api/logos/x.png");
    expect(html).toContain("Notre recommandation");
    expect(html).toContain("Ajouter à mes candidatures");
    expect(html).toContain("vous rappellerons la date limite");
    expect(html).toContain("desabonnement");
    expect(text).not.toMatch(/en bref|conseil de la semaine/i);
  });
  it("phrase des alertes", () => {
    expect(alertSentence({ total: 3, added: ["Contrats nettoyage 35"] })).toContain("Avec vos 3 alertes");
    expect(alertSentence({ total: 1, added: [] })).toContain("Nous continuons de surveiller");
  });
});
