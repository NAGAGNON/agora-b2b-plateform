import { describe, expect, it, vi } from "vitest";
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({}) }));
import { osmRows } from "@/lib/outreach/osm-import";

describe("osmRows", () => {
  it("garde les entreprises et écarte les organismes publics", () => {
    const rows = osmRows(
      [
        { tags: { name: "Plomberie Martin", craft: "plumber", email: "Contact@Martin-Plomberie.fr;autre@x.fr", "addr:postcode": "35000", "ref:FR:SIRET": "123 456 789 00012" } },
        { tags: { name: "Mairie", amenity: "townhall", email: "accueil@ville.fr" } },
        { tags: { name: "Cabinet", healthcare: "doctor", email: "doc@cab.fr" } },
        { tags: { name: "Asso", office: "association", email: "a@b.fr" } },
        { tags: { craft: "plumber", email: "noname@x.fr" } },
        { tags: { name: "Doublon", shop: "bakery", email: "contact@martin-plomberie.fr" } },
        { tags: { name: "École", shop: "books", email: "contact@ecole-x.fr" } },
      ],
      "35",
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ sec: "batiment-technique", h: "43.22A", n: "Plomberie Martin", e: "contact@martin-plomberie.fr", s: "12345678900012", d: "35", pc: "35000" });
  });
  it("prend le département demandé quand le code postal manque", () => {
    expect(osmRows([{ tags: { name: "Garage", shop: "car_repair", email: "g@garage.fr" } }], "29")[0].d).toBe("29");
  });
});
