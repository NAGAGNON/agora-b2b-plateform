import { describe, expect, it } from "vitest";
import { senderPerson } from "@/lib/outreach/sender-person";

describe("senderPerson", () => {
  it("met le prénom d'abord et des majuscules correctes", () => {
    expect(senderPerson("VIAUD Cedric", "SEGULA")).toBe("Cedric Viaud");
    expect(senderPerson("jérôme SOUBEYRAND", "SAFETY VAL")).toBe("Jérôme Soubeyrand");
    expect(senderPerson("Julien toussaint", "Jt industrie")).toBe("Julien Toussaint");
  });
  it("n'invente rien quand le nom n'est pas exploitable", () => {
    expect(senderPerson("Cleansy", "Cleansy")).toBeNull();
    expect(senderPerson("Prestige clean", "Prestige clean")).toBeNull();
    expect(senderPerson("boulot@gmail.com", "BL")).toBeNull();
    expect(senderPerson("admin admin", "x")).toBeNull();
    expect(senderPerson("Équipe LinkProB2B", "LinkProB2B")).toBeNull();
    expect(senderPerson(null, "x")).toBeNull();
  });
});
