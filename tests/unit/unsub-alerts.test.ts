import { describe, expect, it, vi } from "vitest";
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({}) }));
import { unsubAlerts } from "@/lib/daily-report";

describe("unsubAlerts", () => {
  it("signale les campagnes au-dessus de 2 %, avec assez d'envois, de la pire à la moins grave", () => {
    const r = unsubAlerts([
      { client: "A", envoyes: 614, desinscriptions: 16 },
      { client: "B", envoyes: 651, desinscriptions: 11 },
      { client: "C", envoyes: 687, desinscriptions: 8 },
      { client: "D", envoyes: 40, desinscriptions: 3 },
    ]);
    expect(r.map((x) => x.client)).toEqual(["A"]);
    expect(r[0].taux_pourcent).toBe(2.6);
  });
});
