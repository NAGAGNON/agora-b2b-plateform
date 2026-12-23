/** Cadeau de Noël : une seule fois par entreprise, première campagne ou mois de plus, administrateur seulement. */
import { afterAll, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { claimChristmasGift, christmasGift, EXTENDED_UNTIL, giftWaiting } from "@/lib/gifts";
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
    expect(new Date(data![0]!.ends_at!).getTime()).toBeGreaterThanOrEqual(Date.parse("2027-01-31T22:59:00Z"));
    expect(await christmasGift(admin, id)).toMatchObject({ claimed: true, mode: "NEW" });
    expect(await giftWaiting(admin, "noel", id, DAY)).toBe(false);
  });

  it("campagne en cours : elle continue jusqu'au 28 février", async () => {
    const u = await user("gift-more");
    const id = await company(u.client, "Cadeau en plus");
    await admin.from("visibility_boosts").insert({ company_id: id, target: "COMPANY", daily_presentations: 20, duration_days: 30, status: "ACTIVE", starts_at: new Date().toISOString(), ends_at: "2027-01-31T22:59:00Z", free_launch: true });
    expect(await claimChristmasGift(admin, u.client, { companyId: id, userId: u.id, now: DAY })).toEqual({ ok: true, mode: "EXTEND", until: EXTENDED_UNTIL });
    const { data } = await admin.from("visibility_boosts").select("ends_at").eq("company_id", id);
    expect(data).toHaveLength(1);
    expect(new Date(data![0]!.ends_at!).toISOString()).toBe(EXTENDED_UNTIL);
  });

  it("vœux et cadeaux : illisibles depuis le navigateur", async () => {
    const u = await user("gift-rls");
    for (const c of [anon(), u.client])
      for (const t of ["gifts", "greetings"] as const) expect((await c.from(t).select("*").limit(1)).error).not.toBeNull();
  });
});
