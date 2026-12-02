import { describe, expect, it } from "vitest";
import { PERIODS, interpret, periodByKey, slope, stepFor } from "@/lib/admin/evolution";

describe("page Évolution", () => {
  it("propose de 24 h à 13 mois", () => {
    expect(PERIODS[0].key).toBe("24h");
    expect(PERIODS.at(-1)!.key).toBe("13m");
    expect(PERIODS).toHaveLength(3 + 4 + 13);
    expect(periodByKey("inconnu").key).toBe("1m");
  });
  it("découpe en tranches lisibles", () => {
    expect(stepFor(24).interval).toBe("1 hour");
    expect(stepFor(72).interval).toBe("3 hours");
    expect(stepFor(7 * 24).interval).toBe("1 day");
    expect(stepFor(90 * 24).interval).toBe("7 days");
    expect(stepFor(13 * 30 * 24).interval).toBe("30 days");
  });
  it("tendance et interprétation", () => {
    expect(slope([1, 2, 3, 4])).toBeCloseTo(1);
    const up = interpret([1, 1, 3, 3], "inscriptions", "jour");
    expect(up.change).toMatch(/En hausse de 200 %/);
    expect(up.projection).toMatch(/Estimation/);
    expect(interpret([0, 0, 0, 0], "inscriptions", "jour").change).toMatch(/Aucun/);
    expect(interpret([5, 5, 0, 0], "visites", "jour").change).toMatch(/En baisse de 100 %/);
  });
});
