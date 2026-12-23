import { describe, expect, it } from "vitest";
import { isAutomatedHit, isAutomatedVisit } from "@/lib/outreach/tracking";

const req = (ua: string | null, method = "GET") => new Request("https://www.linkprob2b.com/api/outreach/c/x", { method, headers: ua ? { "user-agent": ua } : {} });
const browser = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/129.0 Safari/537.36";
const now = Date.parse("2026-10-15T09:00:00Z");

describe("clics automatiques des messageries", () => {
  it("vérifications de liens (robots, HEAD, sans navigateur, quelques secondes après l'envoi) : non comptées", () => {
    expect(isAutomatedHit(req("Mozilla/5.0 (compatible; Proofpoint URL Defense)"), null, now)).toBe(true);
    expect(isAutomatedHit(req("python-requests/2.31"), null, now)).toBe(true);
    expect(isAutomatedHit(req(null), null, now)).toBe(true);
    expect(isAutomatedHit(req(browser, "HEAD"), null, now)).toBe(true);
    expect(isAutomatedHit(req(browser), new Date(now - 5_000).toISOString(), now)).toBe(true);
    // Antivirus des messageries avec un navigateur complet : 20 s à 2 min après l'envoi
    expect(isAutomatedHit(req(browser), new Date(now - 45_000).toISOString(), now)).toBe(true);
    expect(isAutomatedHit(req(browser), new Date(now - 110_000).toISOString(), now)).toBe(true);
    expect(isAutomatedVisit(new Headers({ "user-agent": browser }), new Date(now - 60_000).toISOString(), now)).toBe(true);
  });

  it("vrai visiteur (navigateur, après l'envoi) et proxy d'images de Gmail : comptés", () => {
    expect(isAutomatedHit(req(browser), new Date(now - 3_600_000).toISOString(), now)).toBe(false);
    expect(isAutomatedHit(req("Mozilla/5.0 (Windows NT 5.1; rv:11.0) Gecko Firefox/11.0 (via ggpht.com GoogleImageProxy)"), null, now)).toBe(false);
  });
});

describe("pause du week-end", () => {
  it("aucun envoi de prospection le samedi ni le dimanche (heure de Paris)", async () => {
    const { isSendPauseDay } = await import("@/lib/outreach/pipeline");
    const prev = process.env.OUTREACH_WEEKEND_SENDS;
    delete process.env.OUTREACH_WEEKEND_SENDS;
    expect(isSendPauseDay(new Date("2026-10-31T10:00:00Z"))).toBe(true); // samedi
    expect(isSendPauseDay(new Date("2026-11-01T22:30:00Z"))).toBe(true); // dimanche 23 h 30 à Paris
    expect(isSendPauseDay(new Date("2026-11-01T23:30:00Z"))).toBe(false); // lundi 0 h 30 à Paris
    expect(isSendPauseDay(new Date("2026-11-04T09:00:00Z"))).toBe(false); // mercredi
    process.env.OUTREACH_WEEKEND_SENDS = "1";
    expect(isSendPauseDay(new Date("2026-10-31T10:00:00Z"))).toBe(false);
    if (prev === undefined) delete process.env.OUTREACH_WEEKEND_SENDS;
    else process.env.OUTREACH_WEEKEND_SENDS = prev;
  });
});

describe("jours de fête", () => {
  it("aucun envoi de campagne les jours fériés, le 24 et le 31 décembre ; reprise le jour ouvré suivant", async () => {
    const { isSendPauseDay } = await import("@/lib/outreach/pipeline");
    const { isWeekendPause } = await import("@/lib/weekend");
    const prev = process.env.OUTREACH_WEEKEND_SENDS;
    delete process.env.OUTREACH_WEEKEND_SENDS;
    const at = (d: string) => isSendPauseDay(new Date(`${d}T10:00:00Z`));
    for (const d of ["2026-12-24", "2026-12-25", "2026-12-31", "2027-01-01", "2027-03-29", "2027-05-06", "2027-05-17", "2027-07-14", "2027-11-01", "2027-11-11", "2028-04-17", "2028-05-25", "2028-06-05"])
      expect([d, at(d)]).toEqual([d, true]);
    for (const d of ["2026-12-23", "2026-12-28", "2026-12-29", "2026-12-30", "2027-01-04", "2027-03-30", "2027-05-07", "2027-05-18"])
      expect([d, at(d)]).toEqual([d, false]);
    expect(isSendPauseDay(new Date("2026-12-23T23:30:00Z"))).toBe(true); // déjà le 24 à Paris
    expect(isSendPauseDay(new Date("2027-01-01T23:30:00Z"))).toBe(true); // samedi 2 janvier
    expect(isWeekendPause(new Date("2026-12-24T10:00:00Z"))).toBe(false); // alertes et veille : inchangées
    if (prev === undefined) delete process.env.OUTREACH_WEEKEND_SENDS;
    else process.env.OUTREACH_WEEKEND_SENDS = prev;
  });
});
