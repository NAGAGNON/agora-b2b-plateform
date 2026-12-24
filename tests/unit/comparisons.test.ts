import { describe, expect, it } from "vitest";
import { COMPARISONS } from "@/content/comparisons";
import { GUIDES } from "@/content/guides";
import { PLANS } from "@/lib/billing/plans";

describe("pages de comparaison", () => {
  it("adresses uniques, tableau complet, sources officielles et date de vérification", () => {
    expect(new Set(GUIDES.map((g) => g.slug)).size).toBe(GUIDES.length);
    for (const c of COMPARISONS) {
      expect(c.updated).toMatch(/\d{4}$/);
      expect(c.note).toContain("Nous éditons LinkProB2B");
      expect(c.sources!.length).toBeGreaterThan(0);
      for (const s of c.sources!) expect(s.url).toMatch(/^https:\/\//);
      for (const r of c.table!.rows) expect(r).toHaveLength(c.table!.head.length);
      expect(c.title.length).toBeLessThanOrEqual(75);
    }
  });

  it("liens internes existants et prix de LinkProB2B identique à la page Tarifs", () => {
    const slugs = new Set(GUIDES.map((g) => `/ressources/${g.slug}`));
    for (const c of COMPARISONS) for (const r of c.related!) if (r.href.startsWith("/ressources/")) expect(slugs).toContain(r.href);
    const pro = PLANS.find((p) => p.code === "PRO")!.priceHT;
    expect(JSON.stringify(COMPARISONS)).toContain(`formule Pro à ${pro} € HT par mois`);
  });
});
