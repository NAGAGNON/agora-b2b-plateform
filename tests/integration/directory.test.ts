/** Annuaire : ville, filtres rapides, photo de carte et fiches les mieux remplies d'abord. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { admin, anon, cleanup, company, days, RUN, user } from "./helpers";

let full = "";
let bare = "";
const search = async (args: Record<string, unknown>) => {
  const { data, error } = await anon().rpc("search_companies", { p_q: `Annuaire ${RUN}`, p_limit: 50, ...args });
  if (error) throw error;
  return data ?? [];
};

beforeAll(async () => {
  const a = await user("annuaire-a");
  const b = await user("annuaire-b");
  bare = await company(a.client, `A Annuaire ${RUN}`, "SUPPLIER");
  full = await company(b.client, `Z Annuaire ${RUN}`, "SUPPLIER");
  await admin.from("companies").update({ city: "Saint-Étienne", postal_code: "42000", department_code: null }).eq("id", full);
  await admin.from("company_profiles").update({ is_public: true }).in("company_id", [bare, full]);
  await admin.from("company_profiles").update({ tagline: "Nettoyage", certifications: ["Qualipropre"], founded_year: 2010 }).eq("company_id", full);
  const { error } = await admin.from("company_photos").insert([
    { company_id: full, storage_path: `${full}/b.webp`, position: 2 },
    { company_id: full, storage_path: `${full}/a.webp`, position: 1 },
  ]);
  if (error) throw error;
});
afterAll(cleanup);

describe("recherche de l'annuaire", () => {
  it("fiche la mieux remplie d'abord, avec sa première photo et son département déduit du code postal", async () => {
    const rows = await search({});
    expect(rows.map((r) => r.id)).toEqual([full, bare]);
    expect(rows[0]).toMatchObject({ photo_path: `${full}/a.webp`, photos_count: 2, certifications: ["Qualipropre"], founded_year: 2010, department_code: "42", available: false, total_count: 2 });
    expect(rows[1]).toMatchObject({ photo_path: null, photos_count: 0 });
  });
  it("ville sans accent ni tiret, département, réalisations, certifications", async () => {
    for (const args of [{ p_city: "saint etienne" }, { p_department: "42" }, { p_with_photos: true }, { p_certified: true }]) expect((await search(args)).map((r) => r.id)).toEqual([full]);
    expect((await search({ p_city: "brest" })).map((r) => r.id)).toEqual([bare]);
    expect(await search({ p_city: "Quimper" })).toEqual([]);
  });
  it("« disponibles maintenant » : seulement avec une disponibilité en ligne", async () => {
    expect(await search({ p_available: true })).toEqual([]);
    const { error } = await admin.from("service_offers").insert({ company_id: bare, title: `Annuaire ${RUN} disponible`, description: "Équipe disponible pour vos chantiers de nettoyage.", sector_slug: "nettoyage-proprete", nationwide: true, status: "PUBLISHED", expires_at: days(20) } as never);
    expect(error).toBeNull();
    expect((await search({ p_available: true })).map((r) => r.id)).toEqual([bare]);
  });
});
