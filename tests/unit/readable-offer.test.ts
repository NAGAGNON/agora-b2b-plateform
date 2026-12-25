import { describe, expect, it } from "vitest";
import { buyerLabel, frenchNature, marketKind, offerTitle } from "@/lib/readable-offer";

describe("titres d'offres lisibles", () => {
  it("titre en capitales : phrase normale, lieux et sigles gardés", () => {
    expect(offerTitle("ENTRETIEN ET NETTOYAGE MANUELS DE LA VOIRIE - PROGRAMME 2027-2030")).toBe("Entretien et nettoyage manuels de la voirie - programme 2027-2030");
    expect(offerTitle("RENOVATION DE L'EHPAD DE MOUVAUX", "MAIRIE DE MOUVAUX")).toBe("Rénovation de l'EHPAD de Mouvaux");
    expect(offerTitle("MAINTENANCE CVC DU CHU - LOT 26S0072B")).toBe("Maintenance CVC du CHU - lot 26S0072B");
    expect(offerTitle("ACCOMPAGNEMENT MANAGERIAL POUR LES BESOINS DU DEPARTEMENT DE LA SARTHE")).toContain("la Sarthe");
  });
  it("titre déjà bien écrit : inchangé, codes remis en clair", () => {
    expect(offerTitle("Maîtrise d'œuvre pour le CCAS")).toBe("Maîtrise d'œuvre pour le CCAS");
    expect(offerTitle("Aire sur l&#039;Adour : assurances")).toBe("Aire sur l'Adour\u00a0: assurances");
    expect(offerTitle("")).toBe("");
  });
  it("acheteurs", () => {
    expect(buyerLabel("MAIRIE DE MOUVAUX")).toBe("Mairie de Mouvaux");
    expect(buyerLabel("SDIS DU NORD")).toBe("SDIS du Nord");
    expect(buyerLabel("RATP")).toBe("RATP");
    expect(buyerLabel("Mairie d&#039;Aire sur l&#039;Adour")).toBe("Mairie d'Aire sur l'Adour");
    expect(buyerLabel("Nantes Métropole")).toBe("Nantes Métropole");
  });
  it("nature du marché, en français", () => {
    expect(marketKind("Mairie de Drancy — Marché de supplies")).toBe("Fournitures");
    expect(marketKind("COMMUNE D'ORNEX — Marché de works")).toBe("Travaux");
    expect(marketKind("Marché de services")).toBe("Services");
    expect(marketKind("Nettoyage de bureaux à Rennes")).toBeNull();
    expect(frenchNature("supplies")).toBe("fournitures");
    expect(frenchNature("services")).toBe("services");
  });
});
