import { describe, expect, it } from "vitest";
import { prettyCity, prettyName, sentenceCase } from "@/lib/outreach/names";

describe("prettyName", () => {
  it("retire la forme juridique et les capitales du registre", () => {
    expect(prettyName("EURL CLIMATHERM")).toBe("Climatherm");
    expect(prettyName("EURL DIETRE FILS")).toBe("Dietre Fils");
    expect(prettyName("EI SEBASTIEN BONIN")).toBe("Sebastien Bonin");
    expect(prettyName("REVERCHON GEORGES ET FILS")).toBe("Reverchon Georges et Fils");
    expect(prettyName("RENOVATION CONCEPT PERE ET FILS")).toBe("Renovation Concept Pere et Fils");
    expect(prettyName("TRANSPORTS DUPONT SARL")).toBe("Transports Dupont");
  });
  it("garde les sigles", () => {
    expect(prettyName("JD HABITAT")).toBe("JD Habitat");
    expect(prettyName("MJ PEINTURE")).toBe("MJ Peinture");
    expect(prettyName("A.B.MENUISERIE")).toBe("A.B. Menuiserie");
    expect(prettyName("SCI DU MOULIN")).toBe("SCI du Moulin");
    expect(prettyName("SAS L'ATELIER D'ARC")).toBe("L'Atelier d'Arc");
    expect(prettyName("PY-ELIAS")).toBe("Py-Elias");
  });
  it("met des majuscules aux noms tout en minuscules", () => {
    expect(prettyName("vanessa dupont")).toBe("Vanessa Dupont");
  });
  it("ne touche pas un nom déjà bien écrit", () => {
    expect(prettyName("SEGULA Technologies")).toBe("SEGULA Technologies");
    expect(prettyName("RC Services")).toBe("RC Services");
    expect(prettyName("Arton topalli")).toBe("Arton topalli");
  });
  it("ne prend pas Saint pour une forme juridique", () => {
    expect(prettyName("SAINT GOBAIN")).toBe("Saint Gobain");
  });
});

describe("sigles", () => {
  it("un sigle reste en capitales, un vrai mot non", () => {
    expect(prettyName("ACP")).toBe("ACP");
    expect(prettyName("ATP DOM")).toBe("ATP Dom");
    expect(prettyName("SARL AXA")).toBe("AXA");
    expect(prettyName("LEROUX ART DECO")).toBe("Leroux Art Deco");
    expect(prettyName("ETS MARTIN")).toBe("Ets Martin");
  });
});

describe("prettyCity", () => {
  it("met en forme une ville en capitales", () => {
    expect(prettyCity("SAINT-ETIENNE")).toBe("Saint-Etienne");
    expect(prettyCity("CHALONS-EN-CHAMPAGNE")).toBe("Chalons-en-Champagne");
    expect(prettyCity("Rennes")).toBe("Rennes");
  });
});

describe("sentenceCase", () => {
  it("remet en minuscules un texte tout en capitales", () => {
    expect(sentenceCase("NETTOYAGE DE BUREAUX ET VITRERIE")).toBe("nettoyage de bureaux et vitrerie");
  });
  it("remet les accents perdus sur les mots de métier", () => {
    expect(sentenceCase("RENOVATION ET PEINTURE INTERIEURE")).toBe("rénovation et peinture intérieure");
  });
  it("laisse un texte normal intact", () => {
    expect(sentenceCase("Nettoyage de bureaux à Rennes")).toBe("Nettoyage de bureaux à Rennes");
  });
});
