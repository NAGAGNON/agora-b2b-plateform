import { describe, expect, it } from "vitest";
import { boampFacts, calmCase, publicText, tedFacts, textCriteria } from "@/lib/notice-facts";
import { durationLabel, openingText } from "@/components/opportunities/offer-facts";

const fra = (t: string) => ({ "@languageID": "FRA", "#text": t });

describe("éléments lus dans l'avis officiel", () => {
  it("format européen (eForms) : description, lots, durée, montant, critères", () => {
    const lot = (name: string, months: string, amount: string) => ({
      "cac:ProcurementProject": {
        "cbc:Name": fra(name),
        "cbc:Description": fra("Détail du lot"),
        "cac:PlannedPeriod": { "cbc:DurationMeasure": { "@unitCode": "YEAR", "#text": months } },
        "cac:RequestedTenderTotal": { "cbc:EstimatedOverallContractAmount": { "@currencyID": "EUR", "#text": amount } },
      },
      "cac:TenderingTerms": { "cac:AwardingTerms": { "cac:AwardingCriterion": { "cac:SubordinateAwardingCriterion": [{ "cbc:AwardingCriterionTypeCode": { "#text": "price" }, "cbc:Description": fra("PRIX DES PRESTATIONS") }, { "cbc:Name": fra("Les critères sont énoncés dans le règlement de la consultation.") }] } } },
    });
    const f = boampFacts(
      JSON.stringify({ EFORMS: { ContractNotice: { "cac:ProcurementProject": { "cbc:Name": fra("Fourniture de pains"), "cbc:Description": fra("Fourniture de pains et viennoiseries pour quatre établissements.\nContact : achats@exemple.fr ou https://exemple.fr\nLivraison chaque matin.") }, "cac:ProcurementProjectLot": [lot("Lot 1 : Carmaux", "4", "100000"), lot("LOT N°02 - PAMPELONNE", "2", "50000")] } } }),
    );
    expect(f).toEqual({
      description: "Fourniture de pains et viennoiseries pour quatre établissements.\nLivraison chaque matin.",
      lots: ["Carmaux", "Pampelonne"],
      lotsCount: 2,
      months: 48,
      amount: 150000,
      criteria: [{ label: "Prix des prestations", weight: null }],
      visit: false,
    });
  });

  it("format national (FNSimple) : critères pondérés et visite", () => {
    const f = boampFacts({ FNSimple: { initial: { procedure: { criteresAttrib: "1- Valeur technique \t50.0 %\n2- Prix des travaux\t40.0 %\n3-Planning d'exécution\t10.0 %" }, natureMarche: { intitule: "Faux plafonds", description: "Faux plafonds", dureeMois: "16", valeurEstimee: { valeur: "90000" } }, informComplementaire: { oui: { visiteDetail: "Sur rendez-vous" } } } } });
    expect(f).toMatchObject({ description: null, months: 16, amount: 90000, visit: true, lotsCount: 1, lots: [] });
    expect(f!.criteria).toEqual([{ label: "Valeur technique", weight: 50 }, { label: "Prix des travaux", weight: 40 }, { label: "Planning d'exécution", weight: 10 }]);
  });

  it("avis illisible ou d'un autre format : rien, jamais d'erreur", () => {
    expect(boampFacts("pas du json")).toBeNull();
    expect(boampFacts({ AUTRE: {} })).toBeNull();
    expect(boampFacts({ EFORMS: {} })).toMatchObject({ description: null, lots: [], amount: null });
  });

  it("Journal officiel européen : texte français uniquement", () => {
    expect(tedFacts({ "description-proc": { fra: "Il s'agit de la fourniture de 6 véhicules en location longue durée." }, "title-lot": { fra: ["5 SUV électriques", "1 break compact"] }, "duration-period-value-lot": ["36", "36"], "duration-period-unit-lot": ["MONTH", "MONTH"], "award-criterion-description-lot": { fra: ["Prix", "Valeur technique"] }, "award-criterion-number-lot": ["60", "40"] })).toMatchObject({ lots: ["5 SUV électriques", "1 break compact"], months: 36, criteria: [{ label: "Prix", weight: 60 }, { label: "Valeur technique", weight: 40 }] });
    expect(tedFacts({ "description-proc": { eng: "Supply of vehicles" } }).description).toBeNull();
  });

  it("aucune coordonnée dans le texte public ; capitales remises en écriture normale", () => {
    expect(publicText("Travaux de peinture. Renseignements : www.mairie.fr. Tél 02 99 12 34 56")).toBe("Travaux de peinture.");
    expect(calmCase("ENTRETIEN DES LOCAUX")).toBe("Entretien des locaux");
    expect(calmCase("SDIS 85")).toBe("SDIS 85");
    expect(textCriteria("Le détail figure au règlement")).toEqual([]);
  });

  it("durée et coupe du texte lisibles", () => {
    expect([12, 18, 16, 48].map(durationLabel)).toEqual(["1 an", "1 an et demi", "16 mois", "4 ans"]);
    expect(openingText("Une phrase courte. Une autre phrase plus longue que la limite.", 30)).toEqual({ shown: "Une phrase courte.", cut: true });
    expect(openingText("court", 30)).toEqual({ shown: "court", cut: false });
  });
});
