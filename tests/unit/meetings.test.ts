import { describe, expect, it } from "vitest";
import { calendarLinks, parisToUtc } from "@/lib/meetings";

describe("rendez-vous", () => {
  it("convertit l'heure de Paris en UTC, hiver et été", () => {
    expect(parisToUtc("2026-12-10", "14:30")?.toISOString()).toBe("2026-12-10T13:30:00.000Z");
    expect(parisToUtc("2027-07-01", "09:00")?.toISOString()).toBe("2027-07-01T07:00:00.000Z");
    expect(parisToUtc("2026-13-40", "25:00")).toBeNull();
  });
  it("prépare les liens d'agenda Google et Outlook", () => {
    const l = calendarLinks({ title: "RDV", start: new Date("2026-12-10T13:30:00Z"), minutes: 30, details: "x", location: "https://teams.microsoft.com/l/abc" });
    expect(l.google).toContain("dates=20261210T133000Z%2F20261210T140000Z");
    expect(l.outlook).toContain("outlook.office.com");
  });
});
