import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ unstable_cache: (fn: unknown) => fn }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));

import { createAdminClient } from "@/lib/supabase/admin";
import { allBuyers, canonicalBuyerSlug, looseBuyerKey, mainBuyers } from "@/lib/queries/buyers";
import { buyerLabel } from "@/lib/readable-offer";

describe("acheteurs publics", () => {
  it("lit tous les acheteurs, même au-delà de 1 000 lignes (limite d'une lecture)", async () => {
    const rows = Array.from({ length: 2345 }, (_, i) => ({ name: `Acheteur ${i}`, slug: `acheteur-${i}`, region: null, open_count: 1, total_count: 1 }));
    const range = vi.fn(async (from: number, to: number) => ({ data: rows.slice(from, Math.min(to + 1, from + 1000)), error: null }));
    vi.mocked(createAdminClient).mockReturnValue({ rpc: () => ({ order: () => ({ range }) }) } as never);
    const all = await allBuyers();
    expect(all).toHaveLength(2345);
    expect(new Set(all.map((b) => b.slug)).size).toBe(2345);
    expect(range).toHaveBeenCalledTimes(3);
  });

  it("regroupe les écritures d'un même acheteur, pas deux acheteurs différents", () => {
    expect(looseBuyerKey("chu-de-dijon-bourgogne")).toBe(looseBuyerKey("chu-dijon-bourgogne"));
    expect(looseBuyerKey("universite-d-avignon")).toBe(looseBuyerKey("avignon-universite"));
    expect(looseBuyerKey("sdis-04")).not.toBe(looseBuyerKey("sdis-06"));
    const all = [
      { slug: "chu-de-dijon-bourgogne", total: 9 },
      { slug: "chu-dijon-bourgogne", total: 12 },
      { slug: "sia-habitat", total: 21 },
    ];
    expect(mainBuyers(all).map((b) => b.slug).sort()).toEqual(["chu-dijon-bourgogne", "sia-habitat"]);
    expect(canonicalBuyerSlug("chu-de-dijon-bourgogne", all)).toBe("chu-dijon-bourgogne");
  });

  it("garde le sigle entre parenthèses en capitales", () => {
    expect(buyerLabel("CAISSE NATIONALE D'ASSURANCE VIEILLESSE (CNAV)")).toMatch(/\(CNAV\)$/);
  });
});
