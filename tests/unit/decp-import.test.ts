import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => null }));
import { cpvMarketType, decpDepartment, mapDecp } from "@/lib/decp-import";

describe("DECP", () => {
  it("convertit un marché attribué avec le nom officiel du titulaire", () => {
    const names = new Map([
      ["41148365400025", { siret: "41148365400025", name: "CARTECH", nature: "5499" }],
      ["26630746100019", { siret: "26630746100019", name: "CHU DE CLERMONT", nature: "7364" }],
      ["12345678900011", { siret: "12345678900011", name: "JEAN DUPONT", nature: "1000" }],
    ]);
    const row = mapDecp(
      { id: "2026T1", objet: "Revêtements de sols", codecpv: "45432100-5", titulaire_id_1: "41148365400025", titulaire_id_2: "12345678900011", acheteur_id: "26630746100019", datepublicationdonnees: "2026-12-14", lieuexecution_code: "63", lieuexecution_typecode: "Code département", source: "MEGALIS BRETAGNE" },
      names,
    );
    expect(row?.winners).toEqual(["CARTECH"]);
    expect(row?.buyer_name).toBe("CHU DE CLERMONT");
    expect(row?.department_code).toBe("63");
    expect(row?.market_type).toBe("TRAVAUX");
    expect(row?.idweb).toBe("decp-megalis-bretagne-2026T1");
  });
  it("ignore un marché sans titulaire connu", () => {
    expect(mapDecp({ id: "x", objet: "Objet long", titulaire_id_1: "99999999999999", datepublicationdonnees: "2026-12-14" }, new Map())).toBeNull();
  });
  it("département et type", () => {
    expect(decpDepartment("35000", "Code postal")).toBe("35");
    expect(cpvMarketType("90910000")).toBe("SERVICES");
  });
});
