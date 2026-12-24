import { describe, expect, it } from "vitest";
import { campaignProgress } from "@/lib/visibility";
import { ownWebsite } from "@/lib/outreach/own-website";
import { allRows, IDS_PER_READ, rowsByIds } from "@/lib/supabase/all-rows";
import { osmSector } from "@/lib/outreach/osm-import";

const at = (d: string) => Date.parse(`${d}T12:00:00Z`);

describe("avancement d'une campagne", () => {
  it("une campagne prolongée suit ses vraies dates, sans total dépassé", () => {
    const b = { starts_at: "2026-11-21T12:00:00Z", ends_at: "2027-01-14T12:00:00Z", duration_days: 30, daily_presentations: 20 };
    const p = campaignProgress(b, 772, at("2026-12-24"));
    expect(p).toMatchObject({ day: 34, days: 54, planned: 0, extended: true });
    expect(p.pct).toBeGreaterThan(50);
    expect(p.pct).toBeLessThan(100);
  });
  it("une campagne normale garde sa durée et son total prévu", () => {
    const b = { starts_at: "2026-12-14T12:00:00Z", ends_at: "2026-12-28T12:00:00Z", duration_days: 14, daily_presentations: 20 };
    const p = campaignProgress(b, 70, at("2026-12-24"));
    expect(p).toMatchObject({ day: 11, days: 14, extended: false });
    expect(p.planned).toBeGreaterThan(0);
    expect(p.pct).toBe(Math.round((70 / p.planned) * 100));
  });
  it("une campagne pas encore démarrée reste au jour 0", () => {
    expect(campaignProgress({ starts_at: null, ends_at: null, duration_days: 14, daily_presentations: 20 }, 0, at("2026-12-24"))).toMatchObject({ day: 0, days: 14, pct: 0 });
  });
});

describe("site de l'entreprise", () => {
  it("un annuaire n'est jamais proposé comme site", () => {
    expect(ownWebsite("https://www.qualit-enr.org")).toBeNull();
    expect(ownWebsite("https://annuaire.pagesjaunes.fr/pros/1")).toBeNull();
    expect(ownWebsite("https")).toBeNull();
    expect(ownWebsite(null)).toBeNull();
  });
  it("le vrai site est gardé, complété si besoin", () => {
    expect(ownWebsite("https://www.atp-dom.fr")).toBe("https://www.atp-dom.fr/");
    expect(ownWebsite("atp-dom.fr")).toBe("https://atp-dom.fr/");
  });
});

describe("lecture de toutes les lignes", () => {
  it("lit au-delà de 1 000 lignes", async () => {
    const all = Array.from({ length: 2345 }, (_, i) => i);
    const got = await allRows((a, b) => Promise.resolve({ data: all.slice(a, b + 1), error: null }));
    expect(got).toEqual(all);
  });
  it("découpe une longue liste d'identifiants", async () => {
    const sizes: number[] = [];
    const ids = Array.from({ length: 679 }, (_, i) => `p${i}`);
    const got = await rowsByIds(ids, (part) => (sizes.push(part.length), Promise.resolve({ data: part, error: null })));
    expect(got).toEqual(ids);
    expect(Math.max(...sizes)).toBeLessThanOrEqual(IDS_PER_READ);
  });
  it("une erreur ne devient jamais « zéro résultat »", async () => {
    let n = 0;
    await expect(rowsByIds(["a"], () => (n++, Promise.resolve({ data: null, error: { message: "Bad Request" } })))).rejects.toThrow("Bad Request");
    expect(n).toBe(2);
  });
});

it("un pressing n'est pas rangé dans le nettoyage professionnel", () => {
  expect(osmSector({ shop: "dry_cleaning" })).toBeNull();
  expect(osmSector({ shop: "laundry" })).toBeNull();
  expect(osmSector({ craft: "cleaning" })).toBe("nettoyage-proprete");
});
