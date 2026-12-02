import { describe, expect, it } from "vitest";
import { parseContactsCsv } from "@/lib/client-contacts";

describe("import de contacts", () => {
  it("lit un CSV Excel (;) avec accents et guillemets, écarte doublons et lignes vides", () => {
    const csv = '﻿Nom;E-mail;Téléphone;Société;Ville\nJean Dupont;JEAN@ex.fr;0601;"Dupont; fils";Rennes\nX;jean@ex.fr;;;\n;;;;\nMarie;pas-un-mail;;Mairie;Vannes';
    const r = parseContactsCsv(csv);
    expect(r.contacts).toHaveLength(2);
    expect(r.contacts[0]).toEqual({ name: "Jean Dupont", email: "jean@ex.fr", phone: "0601", organization: "Dupont; fils", city: "Rennes" });
    expect(r.contacts[1].email).toBeNull();
    expect(r.skipped).toBe(2);
  });
  it("accepte la virgule comme séparateur", () => {
    expect(parseContactsCsv("name,email\nA,a@b.fr").contacts[0]).toMatchObject({ name: "A", email: "a@b.fr" });
  });
});
