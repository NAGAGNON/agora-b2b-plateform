import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { admin, anon } from "./helpers";
import { SITEMAP_MIN_DAYS_LEFT, sitemapOfferFilter } from "@/lib/sitemap-rules";

const DAY = 86_400_000;
const tag = `plan-du-site-${Date.now()}`;
const inDays = (n: number) => new Date(Date.now() + n * DAY).toISOString();

/** Tri du plan du site envoyé à Google : ce qui y entre, ce qui n'y entre pas. */
describe("plan du site : tri des offres", () => {
  beforeAll(async () => {
    const base = { origin: "EXTERNAL" as const, status: "PUBLISHED" as const, visibility: "PUBLIC" as const, is_demo: false, description: "Test du plan du site", published_at: new Date().toISOString() };
    const { error } = await admin.from("opportunities").insert([
      { ...base, type: "PUBLIC_TENDER", title: `${tag} longue`, external_buyer_name: "Ville de Test", response_deadline: inDays(SITEMAP_MIN_DAYS_LEFT + 5) },
      { ...base, type: "PUBLIC_TENDER", title: `${tag} sans date`, external_buyer_name: "Ville de Test", response_deadline: null },
      { ...base, type: "PUBLIC_TENDER", title: `${tag} presque finie`, external_buyer_name: "Ville de Test", response_deadline: inDays(SITEMAP_MIN_DAYS_LEFT - 4) },
      { ...base, type: "EXTERNAL_OPPORTUNITY", title: `${tag} projet à venir`, response_deadline: null },
      { ...base, type: "EXTERNAL_OPPORTUNITY", title: `${tag} projet daté`, response_deadline: inDays(60) },
    ]);
    if (error) throw error;
  });
  afterAll(async () => {
    await admin.from("opportunities").delete().like("title", `${tag}%`);
  });

  it("garde les marchés avec assez de temps pour répondre, écarte les projets à venir et les offres presque finies", async () => {
    // Lecture sans compte, comme le plan du site
    const { data, error } = await anon().from("opportunities").select("title").like("title", `${tag}%`).or(sitemapOfferFilter());
    expect(error).toBeNull();
    expect((data ?? []).map((o) => o.title.replace(`${tag} `, "")).sort()).toEqual(["longue", "sans date"]);
  });

  it("les offres écartées du plan restent publiques : rien n'est supprimé", async () => {
    const { count } = await anon().from("opportunities").select("id", { count: "exact", head: true }).like("title", `${tag}%`);
    expect(count).toBe(5);
  });

  it("garde toujours les besoins publiés par nos membres", async () => {
    const { data: all } = await anon().from("opportunities").select("id").eq("origin", "INTERNAL").eq("status", "PUBLISHED").eq("visibility", "PUBLIC");
    const { data: kept } = await anon().from("opportunities").select("id").eq("origin", "INTERNAL").eq("status", "PUBLISHED").eq("visibility", "PUBLIC").or(sitemapOfferFilter());
    expect(kept?.length).toBe(all?.length);
  });
});
