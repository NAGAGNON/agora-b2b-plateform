/** Règle du gratuit au lancement payant : 5 fiches ou 3 jours pour les nouveaux, payant direct pour les anciens. */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { trialAllowed, welcomePrice } from "@/lib/billing/discovery";
import { admin as typedAdmin, cleanup, company, days, RUN, user } from "./helpers";

const untyped = (c: unknown) => c as SupabaseClient;
const admin = untyped(typedAdmin);
type U = Awaited<ReturnType<typeof user>>;
let fresh: U, former: U;
const opps: string[] = [];
const set = (key: string, value: unknown) => admin.from("platform_settings").upsert({ key, value }, { onConflict: "key" });
const open = async (u: U, i: number) => (await untyped(u.client).rpc("consume_offer_view", { p_opportunity_id: opps[i] })).data;
const link = async (u: U, i: number) => (await untyped(u.client).rpc("consume_official_link", { p_opportunity_id: opps[i] })).data;
const seen = (u: U, i: number, daysAgo: number) =>
  admin.from("offer_views").insert({ user_id: u.id, opportunity_id: opps[i], month: "2026-01-01", created_at: new Date(Date.now() - daysAgo * 86_400_000).toISOString() });

beforeAll(async () => {
  [fresh, former] = await Promise.all([user("decouverte-nouveau"), user("decouverte-ancien")]);
  const other = await user("decouverte-acheteur");
  const co = await company(other.client, "Acheteur découverte");
  const rows = Array.from({ length: 8 }, (_, i) => ({
    company_id: co, type: "QUOTE_REQUEST" as const, status: "PUBLISHED" as const, title: `IT ${RUN} découverte ${i}`,
    description: "Description de test suffisamment longue.", sector_slug: "maintenance-industrielle", city: "Brest", response_deadline: days(20), published_at: new Date().toISOString(),
  }));
  const { data, error } = await typedAdmin.from("opportunities").insert(rows).select("id");
  if (error) throw error;
  opps.push(...data.map((d) => d.id));
  await admin.from("users").update({ created_at: new Date(Date.now() - 40 * 86_400_000).toISOString() }).eq("id", former.id);
  await set("billing.launched_at", new Date(Date.now() - 30 * 86_400_000).toISOString());
});
beforeEach(async () => {
  await set("billing.credits_enabled", true);
  await admin.from("offer_views").delete().in("user_id", [fresh.id, former.id]);
});
afterAll(async () => {
  await set("billing.credits_enabled", false);
  await admin.from("platform_settings").delete().eq("key", "billing.launched_at");
  await cleanup();
});

describe("découverte gratuite", () => {
  it("avant le lancement : tout est ouvert, rien n'est compté", async () => {
    await set("billing.credits_enabled", false);
    for (let i = 0; i < 7; i++) expect(await open(fresh, i)).toMatchObject({ allowed: true, enabled: false });
    const { count } = await admin.from("offer_views").select("user_id", { count: "exact", head: true }).eq("user_id", fresh.id);
    expect(count).toBe(0);
  });

  it("nouveau : 5 fiches, puis la page de l'offre payante ; les fiches ouvertes restent lisibles", async () => {
    for (let i = 0; i < 5; i++) expect(await open(fresh, i)).toMatchObject({ allowed: true, used: i + 1 });
    expect(await open(fresh, 5)).toMatchObject({ allowed: false, reason: "VIEWS", former: false, used: 5, limit: 5 });
    expect(await open(fresh, 0)).toMatchObject({ allowed: true });
    // L'annonce officielle suit la même règle : ouverte pour une fiche déjà vue, fermée pour une nouvelle
    expect(await link(fresh, 0)).toMatchObject({ allowed: true });
    expect(await link(fresh, 5)).toMatchObject({ allowed: false });
  });

  it("nouveau : ouvrir plusieurs fiches en même temps ne dépasse pas la limite", async () => {
    const all = await Promise.all(opps.map((_, i) => open(fresh, i)));
    expect(all.filter((r) => r.allowed)).toHaveLength(5);
  });

  it("nouveau : 3 jours de consultation, même avec moins de 5 fiches ; le 3e jour reste ouvert", async () => {
    await seen(fresh, 0, 6);
    await seen(fresh, 1, 3);
    expect(await open(fresh, 2)).toMatchObject({ allowed: true });
    expect(await open(fresh, 3)).toMatchObject({ allowed: true });
    await admin.from("offer_views").delete().eq("user_id", fresh.id);
    for (const [i, d] of [[0, 9], [1, 6], [2, 3]] as const) await seen(fresh, i, d);
    expect(await open(fresh, 3)).toMatchObject({ allowed: false, reason: "DAYS" });
  });

  it("la limite ne repart pas à zéro le mois suivant", async () => {
    for (let i = 0; i < 5; i++) await seen(fresh, i, 45);
    expect(await open(fresh, 6)).toMatchObject({ allowed: false, reason: "VIEWS" });
  });

  it("ancien inscrit : offre payante dès la première nouvelle fiche ; ses favoris d'avant restent ouverts, pas les nouveaux", async () => {
    expect(await open(former, 0)).toMatchObject({ allowed: false, reason: "FORMER", former: true });
    await admin.from("favorites").insert({ user_id: former.id, opportunity_id: opps[0], created_at: new Date(Date.now() - 35 * 86_400_000).toISOString() });
    await admin.from("favorites").insert({ user_id: former.id, opportunity_id: opps[1] });
    expect(await open(former, 0)).toMatchObject({ allowed: true });
    expect(await open(former, 1)).toMatchObject({ allowed: false });
  });

  it("un inscrit ne peut pas lire l'état d'un autre ni lancer l'offre", async () => {
    expect((await untyped(fresh.client).rpc("free_discovery", { p_user_id: former.id })).error).not.toBeNull();
    expect((await untyped(fresh.client).rpc("launch_paid_offer")).error).not.toBeNull();
  });

  it("essai de 7 jours : seulement pour qui n'a pas encore profité du gratuit ; 19,99 € : nouveaux seulement", async () => {
    const co = await company(fresh.client, "Nouvelle découverte");
    const old = await company(former.client, "Ancienne découverte");
    await typedAdmin.from("companies").update({ created_at: days(-40) }).eq("id", old);
    // Nouveau, découverte en cours : essai proposé, pas encore de réduction
    expect([await trialAllowed(fresh.id, null), await trialAllowed(fresh.id, co), await welcomePrice(fresh.id, co)]).toEqual([true, true, false]);
    // Ancien : ni essai, ni réduction
    expect([await trialAllowed(former.id, old), await welcomePrice(former.id, old)]).toEqual([false, false]);
    // Nouveau compte rattaché à une ancienne entreprise : pas d'essai
    expect(await trialAllowed(fresh.id, old)).toBe(false);
    // Découverte terminée : plus d'essai, mais le tarif de bienvenue (sauf pour une ancienne entreprise)
    for (let i = 0; i < 5; i++) await seen(fresh, i, 0);
    expect([await trialAllowed(fresh.id, co), await welcomePrice(fresh.id, co), await welcomePrice(fresh.id, old)]).toEqual([false, true, false]);
  });
});
