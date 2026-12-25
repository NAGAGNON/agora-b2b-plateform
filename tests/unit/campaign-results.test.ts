import { describe, expect, it } from "vitest";
import { campaignPitch, campaignTotals } from "@/lib/campaign-results-text";

const row = (since: string, presented: number, useful: number, company = since) => ({ company, since, presented, visits: 3, useful, handled: 0, refused: 1 });
const plain = (s: string | null) => s?.replace(/[\u202f\u00a0]/g, " ");

describe("bilan des campagnes", () => {
  it("total de tous les clients et phrase à réutiliser", () => {
    const t = campaignTotals([row("2026-12-02", 749, 1), row("2026-11-24", 860, 2)]);
    expect(t).toEqual({ clients: 2, presented: 1609, visits: 6, useful: 3, handled: 0, refused: 2, since: "2026-11-24" });
    expect(plain(campaignPitch(t))).toBe("Depuis le 24 novembre 2026, les campagnes de visibilité LinkProB2B ont déjà apporté 3 prises de contact à nos clients : réponses favorables, questions et demandes de mise en relation.");
  });
  it("client inscrit deux fois : compté une fois, ses envois restent additionnés", () => {
    expect(campaignTotals([row("2026-12-02", 700, 0, "Prestige clean"), row("2026-12-03", 600, 0, "prestige Clean ")])).toMatchObject({ clients: 1, presented: 1300 });
  });
  it("aucun retour ou aucune campagne : pas de phrase", () => {
    expect(campaignPitch(campaignTotals([row("2026-12-01", 50, 0)]))).toBeNull();
    expect(campaignPitch(campaignTotals([]))).toBeNull();
  });
  it("un seul retour, premier du mois", () => {
    expect(plain(campaignPitch(campaignTotals([row("2027-01-01", 40, 1)])))).toBe("Depuis le 1er janvier 2027, les campagnes de visibilité LinkProB2B ont déjà apporté 1 prise de contact à nos clients : réponses favorables, questions et demandes de mise en relation.");
  });
});
