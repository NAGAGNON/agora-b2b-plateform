import { describe, expect, it } from "vitest";
import { emptyMemoir, memoirDataMissing, memoirText, readMemoir } from "@/lib/memoir-data";
import { memoirParts } from "@/lib/memoir-pdf";
import { readRefs, refsDocument, refsMissing } from "@/lib/references-list";
import { explainDoc } from "@/lib/deposit-platforms";

describe("mémoire rempli par rubriques", () => {
  it("vide : liste ce qui manque ; rempli : texte structuré avec tableaux et planning", () => {
    const d = emptyMemoir(null);
    expect(memoirDataMissing(d).length).toBeGreaterThanOrEqual(2);
    d.intro = "La Ville souhaite un entretien régulier de ses espaces verts, toute l'année.";
    d.team = [{ role: "Gérant", missions: "Suivi du contrat", presence: "Hebdomadaire" }, { role: "Chef d'équipe", missions: "Organisation", presence: "Quotidienne" }];
    d.equipment = [{ item: "Tondeuse", qty: "2", use: "Tonte" }];
    d.steps = d.steps.map((s) => ({ ...s, detail: "Détail de l'étape." }));
    d.planning = d.planning.map((p, i) => ({ ...p, from: String(i + 1), to: String(i + 2) }));
    d.environment = "Tri des déchets verts en filière de compostage.";
    d.safety = "Port des équipements de protection et balisage.";
    expect(memoirDataMissing(d)).toEqual([]);
    const t = memoirText(d, "Entretien");
    const { blocks } = memoirParts(t);
    expect(blocks.filter((b) => b.kind === "table").length).toBeGreaterThanOrEqual(3);
    expect(t).toContain("| Préparation et visite des lieux | 1 à 2 |");
  });
  it("relit des données abîmées sans planter", () => {
    expect(readMemoir({ team: "x" }, "Résumé").intro).toBe("Résumé");
  });
});

describe("liste des principales prestations", () => {
  it("demande au moins 2 lignes complètes, document sans mention du site", () => {
    const l = readRefs(null);
    expect(refsMissing(l).length).toBe(1);
    l[0] = { year: "2025", client: "Mairie de Brest", kind: "public", service: "Entretien", amount: "18 000 €" };
    l[1] = { year: "2024", client: "SCI Les Pins", kind: "privé", service: "Taille", amount: "4 000 €" };
    expect(refsMissing(l)).toEqual([]);
    const h = refsDocument(l, { name: "Démo", siret: "12345678900012", city: "Brest" }, { title: "Entretien", buyer: "Ville", reference: null });
    expect(h).toContain("Mairie de Brest");
    expect(h).not.toMatch(/linkpro/i);
  });
  it("reconnaît les pièces à prendre dans le dossier de l'acheteur", () => {
    expect(explainDoc("Fichier Excel fourni dans le dossier, à remplir avec vos prix").action).toBe("quote");
    expect(explainDoc("Liste des principales prestations des trois dernières années").action).toBe("refs");
  });
});

import { delegationDocument, delegationMissing } from "@/lib/delegation";
import { depositDocuments } from "@/lib/deposit-platforms";
describe("délégation de pouvoir", () => {
  it("ajoutée si le signataire n'est pas le représentant légal ; complète seulement avec les 2 signatures", () => {
    expect(depositDocuments(["Extrait Kbis"], true).some((d) => d.action === "delegation")).toBe(true);
    expect(depositDocuments(["Extrait Kbis"], false).some((d) => d.action === "delegation")).toBe(false);
    const d = { company: "Démo", siret: "12345678900012", address: "1 rue A, 75000 Paris", registry: "", headOffice: "", repName: "Jean Martin", repRole: "Gérant", delegateName: "Marie Durand", delegateRole: "Chargée d'affaires", scope: "consultation" as const, from: "03/12/2026", until: "03/12/2027", place: "Paris", date: "03/12/2026" };
    expect(delegationMissing(d)).toContain("Les deux signatures");
    const png = "data:image/png;base64,iVBORw0KGgo=";
    expect(delegationMissing({ ...d, repSignature: png, delegateSignature: png })).toEqual([]);
    const h = delegationDocument(d, { title: "Entretien", buyer: "Ville", reference: null });
    expect(h).toContain("déclare donner tous les pouvoirs à");
    expect(h).toContain("Bon pour acceptation");
    expect(h).not.toMatch(/linkpro/i);
  });
});

import { mergeSuggestion } from "@/lib/memoir-data";
import { parseMemoirSuggestion } from "@/lib/application-assistant";

describe("propositions du mémoire", () => {
  it("lit le JSON même entouré de texte et ignore les lignes vides", () => {
    const s = parseMemoirSuggestion('Voici :\n{"intro":"Nous répondons.","team":[{"role":"Chef d\'équipe","missions":"Encadre","presence":"Quotidienne"},{"role":""}],"safety":"EPI"} fin');
    expect(s?.intro).toBe("Nous répondons.");
    expect(s?.team).toHaveLength(1);
    expect(s?.safety).toBe("EPI");
    expect(parseMemoirSuggestion("pas de json")).toBeNull();
  });
  it("ne remplace jamais ce que la personne a écrit et met son nom en première ligne", () => {
    const d = emptyMemoir(null);
    d.safety = "Mon texte";
    const out = mergeSuggestion(d, { intro: "Intro", safety: "Autre", quality: "Q", team: [{ role: "Chef", missions: "m", presence: "p" }], steps: [{ step: "A", detail: "x" }] }, { name: "Jean Martin", role: null });
    expect(out.safety).toBe("Mon texte");
    expect(out.quality).toBe("Q");
    expect(out.intro).toBe("Intro");
    expect(out.team[0].role).toContain("Jean Martin");
    expect(out.team[0].role).toContain("[À compléter");
    expect(out.planning.map((p) => p.task)).toEqual(["A"]);
    const withRole = mergeSuggestion(emptyMemoir(null), {}, { name: "Jean Martin", role: "Gérant" });
    expect(withRole.team[0].role).toBe("Gérant (Jean Martin)");
  });
});
