import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/app/actions/visibility", () => ({ boostAudience: vi.fn(), improveCampaignAd: vi.fn(), requestBoost: vi.fn() }));

import { BoostForm } from "@/components/dashboard/boost-form";
import { CHOOSABLE_DAILY, DURATION_OPTIONS, FEATURED_OPTIONS, FORMULAS } from "@/lib/visibility";

const props = {
  targets: [{ value: "COMPANY", label: "Mon entreprise" }],
  freeLaunch: true,
  initialAudience: { members: 40, prospects: 5200 },
  includedLeft: 0,
  includedPlan: "Business",
  options: { sectors: [], regions: [], sizes: [], kinds: [] },
  adDefaults: { company: "Exemple Propreté", city: "Rennes", title: "Nettoyage de bureaux à Rennes", text: "Devis sous 48 h.", points: [] },
  rates: null,
  ownSector: "nettoyage-proprete",
};
const render = (returns: number) => renderToStaticMarkup(createElement(BoostForm, { ...props, returns })).replace(/[\u202f\u00a0]/g, " ").replace(/&#x27;/g, "'");
const hidden = (html: string, name: string) => Number(html.match(new RegExp(`name="${name}" value="(\\d+)"`))?.[1]);

describe("formulaire de campagne", () => {
  it("s'ouvre sur une formule acceptée par le serveur (lancer sans rien changer ne donne pas d'erreur)", () => {
    const html = render(7);
    expect(CHOOSABLE_DAILY as readonly number[]).toContain(hidden(html, "daily"));
    expect(DURATION_OPTIONS as readonly number[]).toContain(hidden(html, "duration"));
    expect(FEATURED_OPTIONS as readonly number[]).toContain(hidden(html, "featured"));
    for (const f of FORMULAS) expect(CHOOSABLE_DAILY as readonly number[]).toContain(f.daily);
  });
  it("montre les prises de contact obtenues et le repère du marché, présenté comme tel", () => {
    const html = render(7);
    expect(html).toContain("7 prises de contact");
    expect(html).toContain("5 à 45 réponses pour 1 000 entreprises contactées");
    expect(html).toContain("ni nos propres résultats ni une garantie");
  });
  it("trop peu de prises de contact : aucun nombre affiché", () => {
    expect(render(3)).not.toContain("prises de contact");
  });
});
