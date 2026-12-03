import { describe, expect, it } from "vitest";
import { noticeLinks } from "@/lib/tender-brief";

describe("noticeLinks", () => {
  it("lit le site de dépôt dans l'avis BOAMP (eForms)", () => {
    const raw = `{"cbc:EndpointID": "https://api.publication.marchesonline.com/externe/apc-consultation-access?consultation_id=4099646", "cbc:WebsiteURI": "https://www.achatpublic.com/sdm/ent2/gen/accueil.action", "x":"https://www.w3.org/2001"}`;
    const l = noticeLinks(raw);
    expect(l[0]).toEqual({ label: "Site de dépôt (profil d'acheteur)", url: "https://api.publication.marchesonline.com/externe/apc-consultation-access?consultation_id=4099646" });
    expect(l.map((x) => x.url)).not.toContain("https://www.w3.org/2001");
  });
  it("lit les champs TED", () => {
    const l = noticeLinks("document-url-lot : https://marches.example.fr/dce\nsubmission-url-lot : https://marches.example.fr/depot");
    expect(l[0].url).toBe("https://marches.example.fr/depot");
    expect(l[1].label).toBe("Documents de la consultation");
  });
  it("rien si pas de lien", () => expect(noticeLinks("aucun lien")).toEqual([]));
});

describe("noticeLinks (entités)", () => {
  it("décode &amp;", () => expect(noticeLinks(`"cbc:EndpointID": "https://x.fr/a?b=1&amp;c=2"`)[0].url).toBe("https://x.fr/a?b=1&c=2"));
});
