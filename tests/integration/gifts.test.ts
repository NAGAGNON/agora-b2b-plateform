/** Cadeau de Noël : une seule fois par entreprise, réduction gardée, première campagne lancée, administrateur seulement. */
import { afterAll, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { claimChristmasGift, christmasGift, giftWaiting } from "@/lib/gifts";
import { admin, anon, cleanup, company, user } from "./helpers";

const DAY = new Date("2026-12-26T10:00:00Z");
afterAll(async () => {
  await cleanup();
});

describe("cadeau de Noël", () => {
  it("sans campagne : la première est lancée, un second clic ne fait rien de plus", async () => {
    const u = await user("gift-new");
    const id = await company(u.client, "Cadeau");
    await admin.from("companies").update({ region: "Bretagne", postal_code: "29200" }).eq("id", id);
    expect(await christmasGift(admin, id)).toMatchObject({ claimed: false, mode: "NEW", missing: null });
    expect(await giftWaiting(admin, "noel", id, DAY)).toBe(true);
    // Avant le 25 décembre : rien ne part
    expect((await claimChristmasGift(admin, u.client, { companyId: id, userId: u.id, now: new Date("2026-12-24T12:00:00Z") })).ok).toBe(false);
    // Une autre personne ne peut pas l'activer, et le cadeau reste disponible
    const other = await user("gift-other");
    expect((await claimChristmasGift(admin, other.client, { companyId: id, userId: other.id, now: DAY })).ok).toBe(false);
    expect((await christmasGift(admin, id)).claimed).toBe(false);

    expect(await claimChristmasGift(admin, u.client, { companyId: id, userId: u.id, now: DAY })).toMatchObject({ ok: true, mode: "NEW" });
    expect(await claimChristmasGift(admin, u.client, { companyId: id, userId: u.id, now: DAY })).toMatchObject({ ok: true, mode: "NEW" });
    const { data } = await admin.from("visibility_boosts").select("status, daily_presentations, ends_at, price_ht").eq("company_id", id);
    expect(data).toHaveLength(1);
    expect(data![0]).toMatchObject({ status: "ACTIVE", daily_presentations: 20 });
    expect(Number(data![0]!.price_ht)).toBe(0);
    // La campagne offerte ne dépasse jamais la veille du lancement payant
    const until = Date.parse((await admin.rpc("free_until")).data!);
    if (until > Date.now()) expect(Date.parse(data![0]!.ends_at!)).toBeLessThanOrEqual(until);
    const { data: g } = await admin.from("gifts").select("detail").eq("company_id", id).single();
    expect(g!.detail).toMatchObject({ percent: 50, from: "2027-01-15", until: "2027-02-15" });
    expect(await christmasGift(admin, id)).toMatchObject({ claimed: true, mode: "NEW" });
    expect(await giftWaiting(admin, "noel", id, DAY)).toBe(false);
  });

  it("campagne en cours : la réduction est gardée, la campagne ne change pas", async () => {
    const u = await user("gift-keep");
    const id = await company(u.client, "Cadeau gardé");
    const ends = new Date(Date.now() + 5 * 86_400_000).toISOString();
    await admin.from("visibility_boosts").insert({ company_id: id, target: "COMPANY", daily_presentations: 20, duration_days: 30, status: "ACTIVE", starts_at: new Date().toISOString(), ends_at: ends, free_launch: true });
    const other = await user("gift-keep-other");
    expect((await claimChristmasGift(admin, other.client, { companyId: id, userId: other.id, now: DAY })).ok).toBe(false);
    expect(await claimChristmasGift(admin, u.client, { companyId: id, userId: u.id, now: DAY })).toEqual({ ok: true, mode: "KEEP" });
    const { data } = await admin.from("visibility_boosts").select("ends_at").eq("company_id", id);
    expect(data).toHaveLength(1);
    expect(new Date(data![0]!.ends_at!).toISOString()).toBe(ends);
  });

  it("vœux et cadeaux : illisibles depuis le navigateur", async () => {
    const u = await user("gift-rls");
    for (const c of [anon(), u.client])
      for (const t of ["gifts", "greetings"] as const) expect((await c.from(t).select("*").limit(1)).error).not.toBeNull();
  });
});
