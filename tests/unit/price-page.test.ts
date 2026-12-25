import { describe, expect, it } from "vitest";
import { counterText, quotaTitle } from "@/components/billing/offer-quota-wall";
import { offerPath } from "@/lib/safe-path";

describe("compteur de la découverte gratuite", () => {
  const d = { used: 3, limit: 5, days: 1, max_days: 3 };
  it("dit où il en est, puis annonce la dernière offre et le dernier jour", () => {
    expect(counterText(d)).toBe("3 offres ouvertes sur 5, découverte gratuite");
    expect(counterText({ ...d, used: 1 })).toBe("1 offre ouverte sur 5, découverte gratuite");
    expect(counterText({ ...d, used: 5 })).toBe("C'était votre dernière offre gratuite");
    expect(counterText({ ...d, days: 3 })).toBe("Dernier jour de votre découverte gratuite");
  });
  it("explique la limite selon sa raison", () => {
    expect(quotaTitle("VIEWS", "FREE", 5, 5)).toContain("5 offres gratuites");
    expect(quotaTitle("DAYS", "FREE", 2, 5)).toContain("3 jours");
    expect(quotaTitle(null, "PRO", 100, 100)).toContain("100 offres sur 100");
  });
});

describe("retour à l'offre après le paiement", () => {
  const id = "e1ef40fe-1851-4ba9-b273-a4742a0524a2";
  it("n'accepte qu'une fiche d'offre du site", () => {
    expect(offerPath(`/opportunites/${id}`)).toBe(`/opportunites/${id}`);
    for (const bad of ["https://ailleurs.fr", "//ailleurs.fr", `/opportunites/${id}/../../admin`, "/dashboard", `https://x.fr/opportunites/${id}`, null, ["a"]]) expect(offerPath(bad)).toBeNull();
  });
});
