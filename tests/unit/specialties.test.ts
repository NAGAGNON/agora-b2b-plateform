import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/queries/platform", () => ({
  getSectors: async () => [{ slug: "transport-logistique", label: "Transport et logistique" }, { slug: "informatique", label: "Informatique" }],
  getDepartments: async () => [],
  getOpenCounts: async () => () => 0,
}));

import { SPECIALTIES, landingTitle, resolveLanding } from "@/lib/landing";
import { parseOpportunityFilters } from "@/lib/search-params";

describe("pages de spécialité", () => {
  const all = Object.entries(SPECIALTIES).flatMap(([sector, list]) => list.map((x) => ({ sector, ...x })));

  it("aucune recherche n'est coupée par la limite de 200 signes, et les guillemets sont fermés", () => {
    for (const x of all) {
      expect(parseOpportunityFilters({ q: x.q }).q, x.slug).toBe(x.q);
      expect(x.q.split('"').length % 2, x.slug).toBe(1);
    }
  });

  it("une seule adresse par spécialité", () => {
    expect(new Set(all.map((x) => `${x.sector}/${x.slug}`)).size).toBe(all.length);
  });

  it("transport pharmaceutique et sanitaire : cherche dans le transport, avec ses conseils", async () => {
    const l = await resolveLanding("transport-logistique", "transport-pharmaceutique-sanitaire");
    expect(l?.fixed.secteur).toBe("transport-logistique");
    expect(l?.guide?.asked.join(" ")).toContain("agrément");
    expect(landingTitle(l!.title, 20, new Date("2026-12-26"))).toBe("Appels d'offres transport pharmaceutique et sanitaire 2026");
  });

  it("coursier, courrier et colis : cherche dans tous les métiers, mais garde la photo et l'alerte du transport", async () => {
    const l = await resolveLanding("transport-logistique", "coursier-courrier-colis");
    expect(l?.fixed.secteur).toBeUndefined();
    expect(l?.sector).toBe("transport-logistique");
    expect(l?.children?.map((c) => c.path)).toContain("/opportunites/transport-logistique/transport-pharmaceutique-sanitaire");
  });

  it("les spécialités existantes ne changent pas", async () => {
    const l = await resolveLanding("informatique", "logiciel");
    expect(l?.fixed).toEqual({ secteur: "informatique", q: "logiciel OR progiciel" });
    expect(l?.guide).toBeUndefined();
  });
});
