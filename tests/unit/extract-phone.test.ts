import { describe, expect, it } from "vitest";
import { extractPhone } from "@/lib/outreach/enrich";

describe("extractPhone", () => {
  it("lien tel: d'abord, format français", () => {
    expect(extractPhone('<a href="tel:+33299112233">Appeler</a>')).toBe("02 99 11 22 33");
  });
  it("numéro écrit dans la page", () => {
    expect(extractPhone("<p>Tél. : 02.99.11.22.33</p>")).toBe("02 99 11 22 33");
  });
  it("jamais de numéro surtaxé ni de faux numéro", () => {
    expect(extractPhone("<p>0892 123 456 ou SIRET 12345678900012</p>")).toBeNull();
  });
});
