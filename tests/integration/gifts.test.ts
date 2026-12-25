/** Cadeau de Noël : une seule fois par entreprise, réduction gardée, première campagne lancée, administrateur seulement. */
import { afterAll, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { claimChristmasGift, christmasGift, giftWaiting } from "@/lib/gifts";
import { queueGreetings } from "@/lib/greetings-send";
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

    expect(await claimChristmasGift(admin, u.client, { companyId: id, userId: u.id, now: DAY })).toMatchObject({ ok: true, mode: "NEW", first: true });
    expect(await claimChristmasGift(admin, u.client, { companyId: id, userId: u.id, now: DAY })).toMatchObject({ ok: true, mode: "NEW", first: false });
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
    expect(await claimChristmasGift(admin, u.client, { companyId: id, userId: u.id, now: DAY })).toEqual({ ok: true, mode: "KEEP", first: true });
    const { data } = await admin.from("visibility_boosts").select("ends_at").eq("company_id", id);
    expect(data).toHaveLength(1);
    expect(new Date(data![0]!.ends_at!).toISOString()).toBe(ends);
  });

  it("après le lancement : prochaine campagne à moitié prix, une seule fois, rendue si la demande est annulée", async () => {
    const launch = (on: boolean) => admin.from("platform_settings").upsert({ key: "billing.free_launch", value: on, description: "Phase de lancement" }, { onConflict: "key" });
    const u = await user("gift-pay");
    const id = await company(u.client, "Cadeau payé");
    const paris = (n: number) => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris" }).format(new Date(Date.now() + n * 86_400_000));
    const ask = async () => {
      const { data, error } = await u.client.rpc("request_visibility_boost", { p_company_id: id, p_target: "COMPANY", p_opportunity_id: null, p_daily: 20, p_featured_days: 0, p_duration_days: 30, p_price_ht: 1 });
      expect(error).toBeNull();
      const { data: b } = await admin.from("visibility_boosts").select("id, price_ht, discount_percent").eq("id", data!).single();
      return b!;
    };
    const close = (boost: string, status: string) => admin.from("visibility_boosts").update({ status }).eq("id", boost);
    await launch(false);
    try {
      // Cadeau pas encore ouvert : prix normal
      const normal = await ask();
      expect([Number(normal.price_ht), normal.discount_percent]).toEqual([249, 0]);
      await close(normal.id, "CANCELLED");
      await admin.from("gifts").insert({ company_id: id, occasion: "noel-2026", claimed_by: u.id, detail: { mode: "KEEP", percent: 50, from: paris(-1), until: paris(1) } });
      const first = await ask();
      expect([Number(first.price_ht), first.discount_percent]).toEqual([124.5, 50]);
      await close(first.id, "CANCELLED");
      const again = await ask();
      expect(Number(again.price_ht)).toBe(124.5);
      await close(again.id, "ENDED");
      const next = await ask();
      expect([Number(next.price_ht), next.discount_percent]).toEqual([249, 0]);
      // Hors dates : plus de réduction ; une autre entreprise ne lit pas celle-ci
      await close(next.id, "CANCELLED");
      await close(again.id, "CANCELLED");
      expect((await u.client.rpc("campaign_discount", { p_company_id: id })).data).toBe(50);
      expect((await (await user("gift-curious")).client.rpc("campaign_discount", { p_company_id: id })).data).toBe(0);
      await admin.from("gifts").update({ detail: { percent: 50, from: paris(-9), until: paris(-1) } }).eq("company_id", id);
      expect((await u.client.rpc("campaign_discount", { p_company_id: id })).data).toBe(0);
    } finally {
      await launch(true);
    }
  });

  it("nouvel an : un seul e-mail par personne, le jour même, sans cadeau", async () => {
    const u = await user("voeux-an");
    const id = await company(u.client, "Voeux");
    await admin.from("company_profiles").upsert({ company_id: id, sectors: ["nettoyage-proprete"] }, { onConflict: "company_id" });
    const mails = async () => (await admin.from("email_outbox").select("subject, payload").eq("user_id", u.id).eq("template", "greeting")).data ?? [];
    expect((await queueGreetings(new Date("2026-12-31T12:00:00Z"))).occasion).toBeNull();
    expect(await mails()).toHaveLength(0);
    expect((await queueGreetings(new Date("2026-12-31T23:05:00Z"))).occasion).toBe("nouvel-an");
    await queueGreetings(new Date("2027-01-01T04:00:00Z"));
    const sent = await mails();
    expect(sent).toHaveLength(1);
    expect(sent[0]!.subject).toContain("Bonne année 2027");
    expect(JSON.stringify(sent[0]!.payload)).toContain("marchés publics ouverts");
    expect(JSON.stringify(sent[0]!.payload)).not.toMatch(/cadeau|offert|moitié prix/);
  });

  it("vœux et cadeaux : illisibles depuis le navigateur", async () => {
    const u = await user("gift-rls");
    for (const c of [anon(), u.client])
      for (const t of ["gifts", "greetings"] as const) expect((await c.from(t).select("*").limit(1)).error).not.toBeNull();
  });
});
