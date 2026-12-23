import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({}) }));
import { fetchBoampAwards, fetchProcedures, fetchTedAwards, isWinner, normalizeCompanyName, noticeSirens, offersReceived } from "@/lib/award-watch";
import { offersLabel } from "@/lib/award-format";
import { resultDue } from "@/lib/result-due";

describe("résultat d'un marché au BOAMP", () => {
  it("relie l'avis de résultat à l'avis de départ et donne l'entreprise retenue", async () => {
    const fetcher = vi.fn(async (url: URL | RequestInfo) => {
      expect(new URL(String(url)).searchParams.get("where")).toContain('annonce_lie in ("26-72738","26-1")');
      return new Response(
        JSON.stringify({
          results: [
            { idweb: "26-107391", annonce_lie: ["26-72738"], titulaire: ["EDENRED FRANCE SAS"], nature: "ATTRIBUTION", dateparution: "2026-11-06", url_avis: "https://www.boamp.fr/pages/avis/?q=idweb:26-107391", donnees: '{"a":{"CompanyID": "21920033400015"},"b":{"CompanyID": "39336513500549"}}' },
            { idweb: "26-9", annonce_lie: ["26-1"], titulaire: null, nature: "ANNULATION", dateparution: "2026-11-07", url_avis: "javascript:alert(1)" },
          ],
        }),
        { status: 200 },
      );
    });
    const awards = await fetchBoampAwards(["26-72738", "26-1", "x y"], fetcher as unknown as typeof fetch);
    expect(awards.get("26-72738")).toEqual({ idweb: "26-107391", titulaires: ["EDENRED FRANCE SAS"], date: "2026-11-06", url: "https://www.boamp.fr/pages/avis/?q=idweb:26-107391", cancelled: false, sirens: ["219200334", "393365135"], offers: [] });
    expect(awards.get("26-1")).toMatchObject({ cancelled: true, titulaires: [], url: "https://www.boamp.fr/pages/avis/?q=idweb:26-9" });
  });

  it("ne fait aucun appel sans avis de départ", async () => {
    const fetcher = vi.fn();
    expect((await fetchBoampAwards([], fetcher as unknown as typeof fetch)).size).toBe(0);
    expect(fetcher).not.toHaveBeenCalled();
  });
});

describe("gagnant d'un marché", () => {
  it("lit les SIREN tels que le BOAMP les écrit (européen en texte ou en objet, français, avec espaces)", () => {
    const raw = '{"a":{"cbc:CompanyID": "15700011800099"},"b":{"cbc:CompanyID": {"@schemeName": "SIRET", "#text": "393 365 135 00549"}},"c":{"codeIdentificationNational":"834086829"},"d":{"cbc:CompanyID": {"@schemeName": "eu", "#text": "83278"}},"e":{"cbc:Telephone":"0232844040"}}';
    expect(noticeSirens(raw)).toEqual(["157000118", "393365135", "834086829"]);
  });

  const award = { titulaires: ["EDENRED FRANCE SAS"], sirens: ["219200334", "393365135"] };
  it("SIREN de l'entreprise cité dans l'avis : gagné, sûr", () => {
    expect(isWinner(award, { siren: "393 365 135", name: "Autre nom" })).toEqual({ won: true, sure: true });
  });
  it("même nom sans SIREN : gagné, à confirmer", () => {
    expect(isWinner(award, { siren: null, name: "Edenred France" })).toEqual({ won: true, sure: false });
  });
  it("autre entreprise : pas gagné", () => {
    expect(isWinner(award, { siren: "123456789", name: "Nettoyage Martin" })).toEqual({ won: false, sure: false });
  });
  it("nom comparable sans forme juridique ni accents", () => {
    expect(normalizeCompanyName("SAS MC Maintenance Industrielle")).toBe("mc maintenance industrielle");
    expect(normalizeCompanyName("Société Générale d'Entretien")).toBe("generale d entretien");
  });
});

describe("nombre d'offres reçues (avis de résultat)", () => {
  const stat = (code: string, n: number) => ({ "efbc:StatisticsCode": { "@listName": "received-submission-type", "#text": code }, "efbc:StatisticsNumeric": String(n) });
  const notice = (lots: unknown[]) => JSON.stringify({ EFORMS: { ContractAwardNotice: { "efac:NoticeResult": { "efac:LotResult": lots } } } });

  it("lit le total par lot, « tenders » d'abord, sinon les offres déposées en ligne", () => {
    expect(offersReceived(notice([{ "efac:ReceivedSubmissionsStatistics": [stat("tenders", 8), stat("t-esubm", 8)] }]))).toEqual([8]);
    expect(offersReceived(notice([{ "efac:ReceivedSubmissionsStatistics": stat("t-esubm", 6) }, { "efac:ReceivedSubmissionsStatistics": [stat("t-sme", 1), stat("tenders", 3)] }]))).toEqual([6, 3]);
    expect(offersReceived("pas du json")).toEqual([]);
    expect(offersReceived(undefined)).toEqual([]);
  });

  it("phrase lisible : une valeur, un écart entre lots, rien si inconnu", () => {
    expect(offersLabel([8])).toBe("8 offres reçues");
    expect(offersLabel([1])).toBe("1 offre reçue");
    expect(offersLabel([6, 3, 0])).toBe("de 3 à 6 offres reçues selon les lots");
    expect(offersLabel([0])).toBeNull();
    expect(offersLabel(undefined)).toBeNull();
  });
});

const P1 = "1260f97c-c2d1-4618-a7e2-ffec4c2f2458";
const P2 = "aed17919-51a9-4d7c-8bfc-3ff64d3012ca";
const P3 = "3afcbb0b-31f1-46bf-bb6b-8e8396b443c0";
const json = (x: unknown) => new Response(JSON.stringify(x), { status: 200 });

describe("résultat retrouvé par l'identifiant de procédure", () => {
  it("lit l'identifiant sur les avis de départ (BOAMP et Journal officiel européen)", async () => {
    const fetcher = vi.fn(async (url: URL | RequestInfo) =>
      String(url).includes("boamp")
        ? json({ results: [{ idweb: "26-110719", contractfolderid: P3 }, { idweb: "26-1", contractfolderid: null }] })
        : json({ notices: [{ "publication-number": "798093-2026", "procedure-identifier": P1 }] }),
    );
    const m = await fetchProcedures(["26-110719", "26-1"], ["798093-2026", "pas-un-avis"], fetcher as unknown as typeof fetch);
    expect([...m]).toEqual([["boamp:26-110719", P3], ["ted:798093-2026", P1]]);
  });

  it("avis de résultat TED : gagnants sans doublon, SIREN, offres reçues, annulation, lots non décidés ignorés", async () => {
    const fetcher = vi.fn(async (_url: URL | RequestInfo, init?: RequestInit) => {
      expect(JSON.parse(String(init?.body)).query).toContain("form-type IN (result)");
      return json({
        notices: [
          { "publication-number": "798093-2026", "procedure-identifier": P1, "publication-date": "2026-11-17+01:00", "winner-name": { fra: ["SUD SERVICE", "VALNETTE", "SUD SERVICE"] }, "winner-identifier": ["834 086 829 00019", "6673-1-1-1"], "winner-selection-status": ["selec-w"], "received-submissions-type-code": ["tenders", "t-sme", "tenders"], "received-submissions-type-val": ["7", "4", "3"] },
          { "publication-number": "2-2026", "procedure-identifier": P2, "publication-date": "2026-12-15+01:00", "winner-selection-status": ["clos-nw", "clos-nw"] },
          { "publication-number": "3-2026", "procedure-identifier": P3, "publication-date": "2026-12-16+01:00", "winner-selection-status": ["open-nw"] },
        ],
      });
    });
    const m = await fetchTedAwards([P1, P2, P3], fetcher as unknown as typeof fetch);
    expect(m.get(P1)).toEqual({ idweb: "798093-2026", titulaires: ["SUD SERVICE", "VALNETTE"], date: "2026-11-17", url: "https://ted.europa.eu/fr/notice/-/detail/798093-2026", cancelled: false, sirens: ["834086829"], offers: [7, 3], source: "ted" });
    expect(m.get(P2)).toMatchObject({ cancelled: true, titulaires: [] });
    expect(m.has(P3)).toBe(false);
  });

  it("BOAMP : le lien écrit dans l'avis ou l'identifiant de procédure suffit", async () => {
    const fetcher = vi.fn(async (url: URL | RequestInfo) => {
      expect(new URL(String(url)).searchParams.get("where")).toBe(`(annonce_lie in ("26-5") or contractfolderid in ("${P1}")) and nature in ("ATTRIBUTION","ANNULATION")`);
      return json({ results: [{ idweb: "26-111004", annonce_lie: ["26-7334"], contractfolderid: P1, titulaire: ["SUD SERVICE", "SUD SERVICE", "SIME"], nature: "ATTRIBUTION", dateparution: "2026-11-17", url_avis: "https://www.boamp.fr/x" }] });
    });
    const m = await fetchBoampAwards(["26-5"], fetcher as unknown as typeof fetch, [P1]);
    expect(m.get(P1)).toMatchObject({ idweb: "26-111004", titulaires: ["SUD SERVICE", "SIME"] });
    expect(m.size).toBe(1);
  });
});

describe("quand demander le résultat", () => {
  const now = Date.parse("2026-12-23T12:00:00Z");
  it("3 semaines après la date limite, sinon 6 semaines après le dépôt", () => {
    expect(resultDue("2026-12-01T12:00:00Z", null, now)).toBe(true);
    expect(resultDue("2026-12-14T12:00:00Z", "2026-10-01", now)).toBe(false);
    expect(resultDue(null, "2026-11-01", now)).toBe(true);
    expect(resultDue(null, "2026-11-17", now)).toBe(false);
    expect(resultDue(null, null, now)).toBe(false);
  });
});
