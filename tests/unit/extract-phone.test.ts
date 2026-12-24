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
  it("ignore les chiffres d'un script et les numéros d'exemple, garde un mobile publié en lien", () => {
    expect(extractPhone("<script>var a=0567793353;var t='01 77 32 19 79'</script>")).toBeNull();
    expect(extractPhone("<p>0230963257 01 23 45 67 89</p>")).toBeNull();
    expect(extractPhone('<a href="tel:06 22 47 03 87">Appeler</a>')).toBe("06 22 47 03 87");
  });
});
