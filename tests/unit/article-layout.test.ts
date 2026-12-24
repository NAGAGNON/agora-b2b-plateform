import { describe, expect, it } from "vitest";
import { GUIDES } from "@/content/guides";
import { GUIDE_VISUALS } from "@/content/guide-visuals";
import { nextGuides } from "@/content/guide-cards";
import { anchor, dateTile, listKind, readingMinutes, splitLabel, splitNumber, tidyText, typo } from "@/lib/article-layout";
import { existsSync } from "node:fs";

describe("mise en page des articles", () => {
  it("chaque guide a sa rubrique, sa photo et trois points essentiels ; des ancres uniques", () => {
    for (const g of GUIDES) {
      const v = GUIDE_VISUALS[g.slug];
      expect(v, g.slug).toBeTruthy();
      expect(existsSync(`public${v.image}`), v.image).toBe(true);
      expect(v.points).toHaveLength(3);
      const ids = g.sections.map((s) => anchor(s.heading));
      expect(new Set(ids).size).toBe(ids.length);
      const next = nextGuides(g).map((n) => n.href);
      expect(next).toHaveLength(3);
      expect(next).not.toContain(`/ressources/${g.slug}`);
    }
  });

  it("présente les listes selon leur contenu", () => {
    expect(listKind("Les 6 étapes", ["Télécharger le dossier."])).toBe("steps");
    expect(listKind("Les erreurs qui font écarter un dossier", ["Le mauvais numéro de lot."])).toBe("avoid");
    expect(listKind("Les limites de LinkProB2B", ["Pas de chantiers privés."])).toBe("limits");
    expect(listKind("Votre offre", ["BPU : la liste des prix.", "DPGF : le tableau des prix."])).toBe("cards");
    expect(listKind("Les pièces", ["Un extrait Kbis.", "Quelques références : chantiers."])).toBe("check");
  });

  it("découpe libellés, numéros et dates sans perdre de texte", () => {
    expect(splitLabel("Kbis : extrait d'immatriculation.")).toEqual({ label: "Kbis", text: "Extrait d'immatriculation." });
    expect(splitLabel("Aucun libellé ici.")).toBeNull();
    expect(splitLabel("Une phrase. Une autre : suite.")).toBeNull();
    expect(splitNumber("2. TED, le journal officiel")).toEqual({ number: "2", title: "TED, le journal officiel" });
    expect(splitNumber("Les 6 étapes")).toEqual({ number: null, title: "Les 6 étapes" });
    expect(anchor("L'acte d'engagement : votre signature")).toBe("l-acte-d-engagement-votre-signature");
    expect(dateTile("28 décembre 2026")).toEqual({ day: "28", month: "déc." });
    expect(dateTile("1er mars 2027")).toEqual({ day: "1", month: "mars" });
    expect(readingMinutes(["mot ".repeat(500), undefined])).toBe(3);
  });

  it("retire les tournures mécaniques des analyses", () => {
    expect(tidyText("Le graphique des acheteurs, généré automatiquement à partir des mêmes données, permet de voir l'écart.")).toBe("Le graphique des acheteurs permet de voir l'écart.");
    expect(tidyText("Le graphique généré automatiquement reprend cette répartition.")).toBe("Le graphique reprend cette répartition.");
    expect(tidyText("La liste détaillée est affichée automatiquement sous cet article.")).toBe("La liste détaillée est affichée plus bas sur cette page.");
  });
});

describe("typographie française", () => {
  it("colle la ponctuation double au mot qui précède", () => {
    expect(typo("Où trouver : « le BOAMP » ? 25 € par mois")).toBe("Où trouver\u00a0: «\u00a0le BOAMP\u00a0»\u00a0? 25\u00a0€ par mois");
  });
});
