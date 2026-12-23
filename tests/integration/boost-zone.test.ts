/**
 * Visibilité : zone, formules et ciblage des campagnes. Le département d'outre-mer se lit sur 3 chiffres
 * (Martinique ≠ Guadeloupe), et une entreprise dont on ne connaît que le département reste joignable.
 */
import { afterAll, describe, expect, it } from "vitest";
import { RUN, admin, cleanup, company, user } from "./helpers";
import { CAMPAIGN_GRID_HT } from "@/lib/visibility";

afterAll(async () => {
  await admin.from("outreach_prospects").delete().like("name", `IT ${RUN}%`);
  await cleanup();
});

const call = async (fn: string, args: Record<string, unknown>) => (await admin.rpc(fn as never, args as never)).data as unknown;

describe("ciblage géographique des campagnes de visibilité", () => {
  it("département d'un code postal, outre-mer sur 3 chiffres", async () => {
    expect(await call("dep_code", { p_postal: "35000" })).toBe("35");
    expect(await call("dep_code", { p_postal: "97232" })).toBe("972");
    expect(await call("dep_code", { p_postal: "97110" })).toBe("971");
    expect(await call("postal_dep", { p_postal: "20000" })).toBe("2A");
    expect(await call("postal_dep", { p_postal: "20200" })).toBe("2B");
    expect(await call("postal_dep", { p_postal: "97110" })).toBe("971");
    expect(await call("postal_dep", { p_postal: "[ND]" })).toBeNull();
  });

  it("grille de prix de la base identique à celle du site", async () => {
    for (const [daily, row] of Object.entries(CAMPAIGN_GRID_HT))
      for (const [days, price] of Object.entries(row)) expect(Number(await call("campaign_price_ht", { p_daily: Number(daily), p_days: Number(days) }))).toBe(price);
  });

  it("campagne offerte : jamais au-delà de la veille du lancement payant", async () => {
    const until = (await admin.rpc("free_until")).data;
    expect(until).toBeTruthy();
    const owner = await user("boost-free-end");
    const co = await company(owner.client, "Fin du gratuit");
    const { data: id, error } = await owner.client.rpc("request_visibility_boost", { p_company_id: co, p_target: "COMPANY", p_opportunity_id: null, p_daily: 20, p_featured_days: 60, p_duration_days: 60, p_price_ht: 0 });
    expect(error).toBeNull();
    const { data: b } = await admin.from("visibility_boosts").select("ends_at, featured_until, starts_at").eq("id", id!).single();
    const full = Date.parse(b!.starts_at!) + 60 * 86_400_000;
    // Une fois la date passée (base de test plus tard dans l'année), la durée normale s'applique
    const expected = Date.parse(until!) > Date.now() ? Math.min(full, Date.parse(until!)) : full;
    for (const d of [b!.ends_at, b!.featured_until]) expect(Math.abs(Date.parse(d!) - expected)).toBeLessThan(5_000);
  });

  it("formules 50 et 100 acceptées, zone et codes d'activité gardés, département sans code postal joignable", async () => {
    const owner = await user("boost-zone");
    const co = await company(owner.client, "Zone");
    const { data: id, error } = await owner.client.rpc("request_visibility_boost", {
      p_company_id: co, p_target: "COMPANY", p_opportunity_id: null as never, p_daily: 50, p_featured_days: 14, p_duration_days: 30, p_price_ht: 0,
      p_targeting: { sectors: ["nettoyage-proprete"], nafs: ["81.21Z", "68.%", "'; drop"], departments: ["35", "XX"] },
    });
    expect(error).toBeNull();
    const { data: b } = await admin.from("visibility_boosts").select("daily_presentations, targeting").eq("id", id!).single();
    expect(b!.daily_presentations).toBe(50);
    expect(b!.targeting).toEqual({ sectors: ["nettoyage-proprete"], nafs: ["81.21Z", "68.%"], departments: ["35"] });

    const mail = (k: string) => `${RUN}-${k}@prospect.test`;
    const base = { source: "test", status: "ACTIVE" };
    const { error: e2 } = await admin.from("outreach_prospects").insert([
      { ...base, name: `IT ${RUN} sans code postal`, email: mail("a"), department_code: "35", naf_code: "68.31Z" },
      { ...base, name: `IT ${RUN} hors zone`, email: mail("b"), department_code: "44", naf_code: "68.31Z" },
      { ...base, name: `IT ${RUN} autre metier`, email: mail("c"), department_code: "35", naf_code: "10.11Z" },
      { ...base, name: `IT ${RUN} activite inconnue`, email: mail("d"), department_code: "35" },
    ]);
    expect(e2).toBeNull();
    const { data: picked } = await admin.rpc("boost_pick_prospects", { p_boost_id: id!, p_limit: 500, p_min_days: 3650, p_widen: 0 });
    const mine = (picked ?? []).map((p) => p.email).filter((e) => e.startsWith(RUN));
    expect(mine).toEqual([mail("a")]);
    const { data: filled } = await admin.from("outreach_prospects").select("region").eq("email", mail("a")).single();
    expect(filled!.region).toBe("Bretagne");

    // Catégorie OpenStreetMap relue (agence immobilière) : l'entreprise devient ciblable, sans code officiel inventé
    await admin.rpc("import_osm_prospects", { batch: [{ n: "x", e: mail("d"), h: "68.31Z", sec: "services-aux-entreprises" }] } as never);
    const { data: hinted } = await admin.from("outreach_prospects").select("naf_code, naf_hint, sectors").eq("email", mail("d")).single();
    expect(hinted).toEqual({ naf_code: null, naf_hint: "68.31Z", sectors: ["services-aux-entreprises"] });
    const { data: again } = await admin.rpc("boost_pick_prospects", { p_boost_id: id!, p_limit: 500, p_min_days: 3650, p_widen: 0 });
    expect((again ?? []).map((p) => p.email).filter((e) => e.startsWith(RUN)).sort()).toEqual([mail("a"), mail("d")]);
  });
});
