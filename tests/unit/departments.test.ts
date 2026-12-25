import { describe, expect, it } from "vitest";
import { DEPARTMENT_NAMES, departmentName, inDepartment } from "@/lib/departments";

describe("départements", () => {
  it("le bon petit mot devant chaque nom", () => {
    expect(inDepartment("75")).toBe("à Paris");
    expect(inDepartment("69")).toBe("dans le Rhône");
    expect(inDepartment("38")).toBe("dans l'Isère");
    expect(inDepartment("13")).toBe("dans les Bouches-du-Rhône");
    expect(inDepartment("72")).toBe("dans la Sarthe");
    expect(inDepartment("35")).toBe("en Ille-et-Vilaine");
    expect(inDepartment("974")).toBe("à La Réunion");
    expect(inDepartment("999")).toBeNull();
  });
  it("les codes des avis officiels ont tous un nom, sans entrer dans les menus", () => {
    expect(departmentName("20")).toBe("Corse");
    expect(departmentName("977")).toBe("Saint-Barthélemy");
    expect(DEPARTMENT_NAMES["977"]).toBeUndefined();
  });
  it("« dans l' » seulement devant une voyelle ou un h", () => {
    for (const code of Object.keys(DEPARTMENT_NAMES)) {
      const t = inDepartment(code)!;
      if (/^dans l'/.test(t)) expect(t).toMatch(/^dans l'[AEIOYÉH]/);
      if (/^dans l[ea] /.test(t)) expect(t).not.toMatch(/^dans l[ea] [AEIOÉ]/);
    }
  });
});
