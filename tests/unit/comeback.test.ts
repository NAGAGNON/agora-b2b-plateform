/** Message aux inscrits inactifs : trois versions courtes, textes validés par le fondateur. */
import { describe, expect, it } from "vitest";
import { comebackEmail, renderComeback, type ComebackPerson } from "@/lib/email/comeback-template";
import { SECTORS } from "@/lib/constants";

const base: ComebackPerson = { firstName: null, signedUp: new Date("2026-11-13T10:00:00Z"), sector: null, region: null, openInRegion: 0, hasProfile: false };
const bretagne = { name: "Bretagne", slug: "bretagne" };

describe("message aux inscrits inactifs", () => {
  it("fiche complète : une question à quatre réponses et le nombre de marchés de sa région", () => {
    const e = comebackEmail({ ...base, firstName: "Lucas", sector: "nettoyage-proprete", region: bretagne, openInRegion: 12, hasProfile: true });
    expect(e).toMatchObject({ kind: "fiche", subject: "Qu'est-ce qui vous a manqué ?", hello: "Bonjour Lucas,", link: { path: "/opportunites/bretagne/nettoyage-proprete" } });
    expect(e.choices).toHaveLength(4);
    expect(e.after.join(" ")).toContain("12 marchés de nettoyage sont ouverts en ce moment en Bretagne");
  });

  it("trop peu de marchés dans la région : aucun chiffre, lien vers toute la France", () => {
    const e = comebackEmail({ ...base, sector: "energie", region: bretagne, openInRegion: 2, hasProfile: true });
    expect(e.after.join(" ")).not.toMatch(/marchés de l'énergie sont ouverts/);
    expect(e.link).toEqual({ label: "Voir les marchés de l'énergie", path: "/opportunites/energie" });
  });

  it("sans fiche : la ville seulement si le métier est connu, sinon le métier et la ville", () => {
    const city = comebackEmail({ ...base, sector: "transport-logistique", viewedAt: new Date("2026-10-20T10:00:00Z") });
    expect(city).toMatchObject({ kind: "ville", link: { path: "/dashboard/alertes?secteur=transport-logistique" } });
    expect(city.before[0]).toMatch(/^En octobre, vous avez regardé des marchés de transport/);
    expect(comebackEmail(base)).toMatchObject({ kind: "metier", subject: "Quel est votre métier ?", hello: "Bonjour," });
  });

  it("chaque métier du site a sa formule dans la phrase", () => {
    for (const s of SECTORS) expect(comebackEmail({ ...base, sector: s.slug }).kind, s.slug).toBe("ville");
  });

  it("ni tiret long, ni mention d'IA, ni nom de famille ; lien de désinscription dans les deux formats", () => {
    for (const p of [base, { ...base, sector: "conseil" }, { ...base, sector: "conseil", region: bretagne, openInRegion: 9, hasProfile: true }]) {
      const { html, text } = renderComeback(comebackEmail(p), "https://www.linkprob2b.com", "https://www.linkprob2b.com/api/compte/desabonnement?jeton=x");
      expect(text).not.toMatch(/[–—]|\bIA\b|intelligence artificielle|Yéo|undefined|null/i);
      expect(text).toContain("Guy-Roland");
      for (const out of [html, text]) expect(out).toContain("/api/compte/desabonnement?jeton=x");
    }
  });
});
