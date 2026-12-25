import { afterEach, describe, expect, it, vi } from "vitest";
import { hotLeadMessage } from "@/lib/outreach/hot-lead";

const tuesday = new Date("2026-12-29T09:00:00Z");
afterEach(() => vi.unstubAllEnvs());

describe("alerte « une entreprise a regardé votre fiche »", () => {
  it("nom lisible, téléphone connu, site de l'entreprise", () => {
    const m = hotLeadMessage({ name: "CONSEIL DEPARTEMENTAL 31", city: "TOULOUSE", phone: "05 00 00 00 00", email: "a@exemple.fr", website: "https://www.exemple.fr" }, tuesday);
    expect(m.title).toBe("Conseil Departemental 31 a regardé votre fiche : appelez aujourd'hui");
    expect(m.body).toContain("(Toulouse)");
    expect(m.body).toContain("Téléphone : 05 00 00 00 00.");
    expect(m.body).toContain("Site : https://www.exemple.fr/");
  });

  it("annuaire enregistré comme site : jamais donné comme celui de l'entreprise, on propose d'écrire", () => {
    const m = hotLeadMessage({ name: "ELSASS SOLAR", city: null, phone: null, email: "y@exemple.fr", website: "https://www.qualit-enr.org" }, tuesday);
    expect(m.title).toBe("Elsass Solar a regardé votre fiche : écrivez-lui aujourd'hui");
    expect(m.body).not.toContain("qualit-enr");
    expect(m.body).not.toContain("éléphone");
    expect(m.body).toContain("E-mail : y@exemple.fr");
  });

  it("jour férié ou week-end : on ne demande pas d'appeler le jour même", () => {
    vi.stubEnv("OUTREACH_WEEKEND_SENDS", "");
    expect(hotLeadMessage({ name: "Dupont", phone: "01" }, new Date("2026-12-25T09:00:00Z")).title).toBe("Dupont a regardé votre fiche : appelez au prochain jour ouvré");
  });
});
