import { describe, expect, it } from "vitest";
import { comparisonOfDay, GUIDES, publishedGuides } from "@/content/guides";
import { nextGuides } from "@/content/guide-cards";
import { GUIDE_VISUALS } from "@/content/guide-visuals";
import { WEEKLY_COMPARISONS } from "@/content/weekly-comparisons";

const day = (d: string) => new Date(`${d}T09:00:00Z`);

describe("deux comparatifs par semaine", () => {
  it("un le mardi, un le jeudi, sans trou ni doublon", () => {
    const days = WEEKLY_COMPARISONS.map((c) => c.publishOn);
    expect(new Set(days).size).toBe(days.length);
    expect([...days].sort()).toEqual(days);
    for (const d of days) expect([2, 4]).toContain(day(d).getUTCDay());
    for (let i = 2; i < days.length; i++) expect(day(days[i]).getTime() - day(days[i - 2]).getTime()).toBe(7 * 86_400_000);
  });

  it("invisible avant son jour, visible dès minuit à Paris", () => {
    const has = (d: Date) => publishedGuides(d).some((g) => g.slug === "sous-traitance-ou-groupement");
    expect(has(new Date("2026-12-28T22:59:00Z"))).toBe(false);
    expect(has(new Date("2026-12-28T23:00:00Z"))).toBe(true);
    expect(comparisonOfDay(day("2026-12-29"))?.slug).toBe("sous-traitance-ou-groupement");
    expect(comparisonOfDay(day("2026-12-30"))).toBeNull();
    expect(publishedGuides(day("2027-01-21"))).toHaveLength(GUIDES.length);
  });

  it("tableau complet, sources, titre court, photo différente et liens vers des pages déjà parues", () => {
    expect(new Set(WEEKLY_COMPARISONS.map((c) => GUIDE_VISUALS[c.slug].image)).size).toBe(WEEKLY_COMPARISONS.length);
    for (const c of WEEKLY_COMPARISONS) {
      expect(c.title.length).toBeLessThanOrEqual(75);
      expect(c.updated).toMatch(/\d{4}$/);
      expect(c.sources!.length).toBeGreaterThan(0);
      for (const s of c.sources!) expect(s.url).toMatch(/^https:\/\//);
      for (const r of c.table!.rows) expect(r).toHaveLength(c.table!.head.length);
      expect(JSON.stringify(c)).not.toMatch(/[—–]/);
      const seen = new Set(publishedGuides(day(c.publishOn)).map((g) => `/ressources/${g.slug}`));
      for (const r of c.related!) if (r.href.startsWith("/ressources/")) expect(seen, `${c.slug} → ${r.href}`).toContain(r.href);
      expect(nextGuides(c)).toHaveLength(3);
    }
  });
});
