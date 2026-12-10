import { describe, expect, it } from "vitest";
import { docKind, reusableDocs } from "@/lib/doc-reuse";

describe("pièces réutilisables d'une candidature à l'autre", () => {
  it("reconnaît les pièces administratives, jamais les pièces propres au marché", () => {
    expect(docKind("Kbis (extrait d'immatriculation de l'entreprise) de moins de 3 mois")).toBe("kbis");
    expect(docKind("Attestation de vigilance URSSAF")).toBe("urssaf");
    expect(docKind("Attestation d'assurance responsabilité civile")).toBe("assurance");
    expect(docKind("DC1 (lettre de candidature)")).toBeNull();
    expect(docKind("Mémoire technique")).toBeNull();
    expect(docKind("Devis détaillé")).toBeNull();
  });
  it("ne reprend une pièce que si elle est encore valable", () => {
    const now = new Date("2026-12-10").getTime();
    const r = reusableDocs(
      [
        { title: "Marché A", at: "2026-11-20T10:00:00Z", docs: ["Kbis de moins de 3 mois"] },
        { title: "Marché B", at: "2026-05-01T10:00:00Z", docs: ["Attestation URSSAF"] },
      ],
      now,
    );
    expect(r.kbis?.offer).toBe("Marché A");
    expect(r.urssaf).toBeUndefined();
  });
});

import { docRequirement } from "@/lib/doc-reuse";
describe("docRequirement", () => {
  it("classe les pièces", () => {
    expect(docRequirement("Extrait Kbis de moins de 3 mois")).toBe("required");
    expect(docRequirement("Pouvoir du signataire, le cas échéant")).toBe("conditional");
    expect(docRequirement("DC4 en cas de sous-traitance")).toBe("conditional");
    expect(docRequirement("Planning prévisionnel (facultatif)")).toBe("recommended");
  });
});
