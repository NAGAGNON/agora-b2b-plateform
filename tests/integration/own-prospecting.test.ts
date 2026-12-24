/** Prospection de LinkProB2B pour elle-même : entreprises jamais contactées, un marché de leur métier, réponse suivie. */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { admin, RUN } from "./helpers";
import { ownReport, queueOwnProspecting } from "@/lib/outreach/own";
import { detectReplies } from "@/lib/outreach/replies";
import { queueFollowUps } from "@/lib/visibility-send";

const KEY = "outreach.own";
const CURSOR = "private.outreach_replies_cursor";
const T = `Propre ${RUN}`;
let saved: { key: string; value: unknown }[] = [];
let known = new Set<string>();
const opps: string[] = [];

async function must<T>(q: PromiseLike<{ data: T; error: { message: string } | null }>): Promise<NonNullable<T>> {
  const { data, error } = await q;
  if (error || !data) throw new Error(error?.message ?? "aucune donnée");
  return data;
}
const firm = (key: string, over = {}) =>
  must(
    admin
      .from("outreach_prospects")
      .insert({ name: `${T} ${key}`, email: `${key}-${RUN}@own.example`, source: "Test", naf_code: "81.21Z", postal_code: "48000", department_code: "48", city: "MENDE", size_range: "3 à 5 salariés", ...over })
      .select("id")
      .single(),
  );
const rows = async () => (await must(admin.from("outreach_recipients").select("id, status, sequence_step, replied_at, prospect:outreach_prospects!inner(name), items:outreach_recipient_opportunities(opportunity_id)").like("prospect.name", `${T}%`))) as unknown as { id: string; status: string; sequence_step: number; prospect: { name: string }; items: { opportunity_id: string }[] }[];

beforeAll(async () => {
  vi.stubEnv("RESEND_API_KEY", "re_test");
  vi.stubEnv("OUTREACH_WEEKEND_SENDS", "1");
  saved = (await admin.from("platform_settings").select("key, value").in("key", [KEY, CURSOR])).data ?? [];
  known = new Set(((await admin.from("outreach_campaigns").select("id").eq("kind", "OWN")).data ?? []).map((c) => c.id));
  const o = await must(
    admin
      .from("opportunities")
      .insert({ type: "PUBLIC_TENDER", origin: "EXTERNAL", status: "PUBLISHED", visibility: "PUBLIC", title: "Nettoyage des locaux de la mairie et des écoles", description: "Prestations de nettoyage des bâtiments communaux.", sector_slug: "nettoyage-proprete", department_code: "48", region: "Occitanie", response_deadline: new Date(Date.now() + 40 * 86_400_000).toISOString(), published_at: new Date().toISOString(), external_buyer_name: "Commune de Mende" })
      .select("id")
      .single(),
  );
  opps.push(o.id);
  await firm("ok");
  await firm("deja", { last_contacted_at: new Date().toISOString() });
  await firm("loin", { postal_code: "29200", department_code: "29", city: "BREST" });
  await firm("autre-metier", { naf_code: "43.91A" });
  await firm("grand-groupe", { size_range: "500 à 999 salariés" });
});
afterAll(async () => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  await admin.from("platform_settings").delete().in("key", [KEY, CURSOR]);
  if (saved.length) await admin.from("platform_settings").upsert(saved as never);
  const mine = ((await admin.from("outreach_campaigns").select("id").eq("kind", "OWN")).data ?? []).filter((c) => !known.has(c.id));
  if (mine.length) await admin.from("outreach_campaigns").delete().in("id", mine.map((c) => c.id));
  await admin.from("outreach_prospects").delete().like("name", `${T}%`);
  await admin.from("opportunities").delete().in("id", opps);
});
const set = (value: object) => admin.from("platform_settings").upsert({ key: KEY, value: value as never });

describe("prospection de LinkProB2B", () => {
  it("rien tant qu'elle n'est pas activée, ni avant la date prévue", async () => {
    await admin.from("platform_settings").delete().eq("key", KEY);
    await queueOwnProspecting(admin);
    await set({ enabled: true, starts_on: "2099-01-04", daily: 30 });
    await queueOwnProspecting(admin);
    expect(await rows()).toHaveLength(0);
    expect((await ownReport(admin))?.etat).toContain("programmée");
  });
  it("choisit seulement une petite entreprise jamais contactée, avec un marché de son métier et de son département", async () => {
    await set({ enabled: true, starts_on: "2026-01-01", daily: 30 });
    await queueOwnProspecting(admin);
    const r = await rows();
    expect(r.map((x) => x.prospect.name)).toEqual([`${T} ok`]);
    expect(r[0]).toMatchObject({ status: "PENDING", sequence_step: 1 });
    expect(r[0].items.map((i) => i.opportunity_id)).toEqual(opps);
    // Deuxième passage du jour : jamais la même entreprise deux fois
    await queueOwnProspecting(admin);
    expect(await rows()).toHaveLength(1);
  });
  it("sans réponse : une relance après 3 jours, dans la limite du jour ; aucune si l'entreprise s'est désinscrite", async () => {
    const [r] = await rows();
    const campaign = (await must(admin.from("outreach_recipients").select("campaign_id").eq("id", r.id).single())).campaign_id;
    const sentDaysAgo = (d: number, over = {}) => {
      const at = new Date(Date.now() - d * 86_400_000).toISOString();
      return admin.from("outreach_recipients").update({ status: "SENT", sequence_step: 1, sent_at: at, created_at: at, unsubscribed_at: null, ...over }).eq("id", r.id);
    };
    await sentDaysAgo(2);
    expect(await queueFollowUps(admin, campaign, 10)).toBe(0);
    await sentDaysAgo(4, { unsubscribed_at: new Date().toISOString() });
    expect(await queueFollowUps(admin, campaign, 10)).toBe(0);
    await sentDaysAgo(4);
    expect(await queueFollowUps(admin, campaign, 0)).toBe(0);
    await queueOwnProspecting(admin);
    expect((await rows())[0]).toMatchObject({ status: "PENDING", sequence_step: 2 });
    // La relance en file compte dans la limite du jour
    expect(await queueFollowUps(admin, campaign, 1)).toBe(0);
    await sentDaysAgo(0);
  });
  it("réponse positive, même avec un numéro en signature : le lien de l'annonce part", async () => {
    const [r] = await rows();
    await admin.from("outreach_recipients").update({ status: "SENT", sent_at: new Date().toISOString() }).eq("id", r.id);
    await admin.from("platform_settings").delete().eq("key", CURSOR);
    const id = randomUUID();
    const real = globalThis.fetch;
    vi.stubGlobal("fetch", async (url: string | URL | Request, init?: RequestInit) => {
      const u = String(url instanceof Request ? url.url : url);
      if (u.includes("/emails/receiving?")) return Response.json({ data: [{ id, from: `ok-${RUN}@own.example`, subject: "Re: Marché de nettoyage", created_at: new Date().toISOString() }] });
      if (u.includes(`/emails/receiving/${id}`)) return Response.json({ text: "Oui, je veux bien.\n\nPaul Martin\n06 00 00 00 24", headers: {} });
      if (u.includes("api.resend.com")) return Response.json({ id: randomUUID() });
      return real(url, init);
    });
    expect((await detectReplies(admin)).replies).toBe(1);
    expect((await rows())[0]).toMatchObject({ status: "PENDING", sequence_step: 4 });
    expect(await ownReport(admin)).toMatchObject({ contactees: 1, reponses: 1, refus: 0 });
  });
});
