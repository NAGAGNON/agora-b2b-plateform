import { describe, expect, it } from "vitest";
import { resolveDepartment } from "@/lib/company-department";
import { decodeEntities } from "@/lib/html-entities";

describe("département de l'entreprise", () => {
  it.each([
    ["MONTOIR-DE-BRETAGNE", "44550", "44"],
    ["Bégard", "22140", "22"],
    ["Saint Sauveur en rue", null, "42"],
    ["St Sauveur en rue", null, "42"],
    ["Chamonix mont blanc (74400)", null, "74"],
    ["26000 Valence", null, "26"],
    ["Ajaccio", "20000", "2A"],
    ["Bastia", "20200", "2B"],
    ["St Leu", "97436", "974"],
    ["RUNGIS", null, "94"],
  ])("%s %s → %s", (city, cp, dep) => expect(resolveDepartment(city, cp)).toBe(dep));

  it("ne devine rien : ville étrangère, inconnue ou nom porté par plusieurs départements", () => {
    expect(resolveDepartment("Antananarivo", "01010")).toBeNull();
    expect(resolveDepartment("Bengaluru", null)).toBeNull();
    expect(resolveDepartment("Toulouqe", null)).toBeNull();
    expect(resolveDepartment("Saint-Denis", null)).toBeNull();
    expect(resolveDepartment(null, null)).toBeNull();
  });
});

describe("caractères codés", () => {
  it("remet en clair, même codés deux fois, sans toucher au reste", () => {
    expect(decodeEntities("Département de l&#039;Oise")).toBe("Département de l'Oise");
    expect(decodeEntities("Département de l&amp;#039;Oise")).toBe("Département de l'Oise");
    expect(decodeEntities("R&amp;D &quot;études&quot;")).toBe('R&D "études"');
    expect(decodeEntities("Dupont & Fils; Travaux")).toBe("Dupont & Fils; Travaux");
  });
});
