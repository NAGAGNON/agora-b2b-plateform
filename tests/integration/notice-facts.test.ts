/** Lecture de l'avis officiel des offres ouvertes : enregistrée une fois, invisible hors du serveur. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { admin, anon, RUN } from "./helpers";
import { importNoticeFacts } from "@/lib/notice-facts-import";

const idweb = `26-9${String(Date.now()).slice(-5)}`;
let id = "";

beforeAll(async () => {
  const { data: o, error } = await admin
    .from("opportunities")
    .insert({ type: "EXTERNAL_OPPORTUNITY", origin: "EXTERNAL", status: "PUBLISHED", visibility: "PUBLIC", is_demo: false, title: `IT ${RUN} nettoyage`, summary: "Avis de test.", description: "Avis de test : nettoyage de locaux.", external_buyer_name: "Ville test", published_at: new Date(Date.now() + 60_000).toISOString() })
    .select("id")
    .single();
  if (error) throw error;
  id = o.id;
  const { data: src } = await admin.from("external_sources").select("id").eq("code", "boamp").single();
  const { error: e2 } = await admin.from("opportunity_sources").insert({ opportunity_id: id, source_id: src!.id, external_id: idweb, original_url: `https://www.boamp.fr/pages/avis/?q=idweb:${idweb}`, is_primary: true });
  if (e2) throw e2;
});
afterAll(async () => {
  await admin.from("opportunities").delete().eq("id", id);
});

describe("éléments de l'avis officiel", () => {
  it("lit l'avis, l'enregistre, et ne le redemande pas", async () => {
    const asked: string[] = [];
    const fetcher = (async (url: URL | string) => {
      asked.push(String(url));
      return new Response(JSON.stringify({ results: [{ idweb, donnees: JSON.stringify({ FNSimple: { initial: { natureMarche: { intitule: "Nettoyage", description: "Nettoyage des écoles et de la mairie, tous les soirs de la semaine.", dureeMois: "24" } } } }) }], notices: [] }), { status: 200 });
    }) as typeof fetch;
    await importNoticeFacts(admin, { deadline: Date.now() + 20_000, fetcher });
    const { data } = await admin.from("opportunity_facts").select("facts").eq("opportunity_id", id).single();
    expect(data!.facts).toMatchObject({ description: "Nettoyage des écoles et de la mairie, tous les soirs de la semaine.", months: 24 });
    const before = asked.length;
    await importNoticeFacts(admin, { deadline: Date.now() + 20_000, fetcher });
    expect(asked.slice(before).some((u) => decodeURIComponent(u).includes(idweb))).toBe(false);
  });

  it("table et fonction fermées aux visiteurs", async () => {
    const { data } = await anon().from("opportunity_facts").select("facts").eq("opportunity_id", id);
    expect(data ?? []).toEqual([]);
    const { error } = await anon().rpc("opportunities_without_facts", { p_limit: 1 });
    expect(error).not.toBeNull();
  });
});
