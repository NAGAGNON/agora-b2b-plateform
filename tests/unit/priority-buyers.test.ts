import { describe, expect, it } from "vitest";
import { priorityBuyers } from "@/lib/priority-buyers";

describe("priorityBuyers", () => {
  it("nettoyage : syndics et bureaux en tête", () => {
    const n = priorityBuyers(["nettoyage-proprete"]);
    expect(n).toContain("68.32A");
    expect(n).toContain("69.20Z");
  });
  it("secteur général précisé par la présentation", () => {
    expect(priorityBuyers(["services-aux-entreprises"], "Société de sécurité privée, gardiennage")).toContain("55.10Z");
    expect(priorityBuyers(["services-aux-entreprises"], "Transport de marchandises")).toContain("46.73%");
  });
  it("secteur général seul : bureaux et syndics", () => {
    expect(priorityBuyers(["services-aux-entreprises"], "")).toContain("68.32A");
  });
  it("rien d'inconnu", () => {
    expect(priorityBuyers([], "")).toEqual([]);
  });
});
