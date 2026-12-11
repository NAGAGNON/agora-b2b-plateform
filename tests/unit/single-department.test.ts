import { describe, expect, it } from "vitest";
import { singleDepartment } from "@/lib/collect/connectors";

describe("singleDepartment", () => {
  it("garde un département unique", () => {
    expect(singleDepartment("35")).toBe("35");
    expect(singleDepartment(["2A"])).toBe("2A");
  });
  it("ignore une liste de plusieurs départements (projet national)", () => {
    expect(singleDepartment("01|02|03|2A|95")).toBeNull();
    expect(singleDepartment(["13", "83"])).toBeNull();
  });
  it("null si vide", () => {
    expect(singleDepartment(null)).toBeNull();
  });
});
