/** Lien de campagne ouvert par une messagerie : rien n'est compté. Vraie personne sur la fiche : visite comptée, client prévenu. */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { admin, anon, cleanup, company, days, RUN, user } from "./helpers";
import { GET as openLink } from "@/app/api/outreach/c/[token]/route";
import { confirmCampaignVisit } from "@/lib/outreach/confirmed-visit";
import { recipientToken } from "@/lib/outreach/token";

const slug = `visite-${RUN}`.toLowerCase().replace(/[^a-z0-9-]/g, "-");
let clientId = "";
let companySlug = "";
let campaignId = "";
let prospectId = "";
let recipientId = "";
let token = "";

async function must<T>(q: PromiseLike<{ data: T; error: { message: string } | null }>): Promise<NonNullable<T>> {
  const { data, error } = await q;
  if (error || !data) throw new Error(error?.message ?? "aucune donnée");
  return data;
}
const clickedAt = async () => (await must(admin.from("outreach_recipients").select("clicked_at").eq("id", recipientId).single())).clicked_at;
const clicks = async () => (await admin.from("outreach_events").select("id").eq("recipient_id", recipientId).eq("type", "CLICK")).data?.length;
const alerts = async () => (await admin.from("notifications").select("title").eq("user_id", clientId).eq("type", "campaign_hot_lead")).data ?? [];

beforeAll(async () => {
  const c = await user("visite");
  clientId = c.id;
  const co = await company(c.client, `Visite ${RUN}`, "SUPPLIER");
  companySlug = (await must(admin.from("companies").select("slug").eq("id", co).single())).slug;
  const boost = await must(admin.from("visibility_boosts").insert({ company_id: co, target: "COMPANY", status: "ACTIVE", duration_days: 30, starts_at: days(-1), ends_at: days(20) }).select("id").single());
  const camp = await must(admin.from("outreach_campaigns").insert({ kind: "BOOST", boost_id: boost.id, status: "VALIDATED", campaign_date: new Date().toISOString().slice(0, 10), min_score: 0, subject_template: "x", intro_template: JSON.stringify({ slug }) }).select("id").single());
  campaignId = camp.id;
  const p = await must(admin.from("outreach_prospects").insert({ name: `IT ${RUN} VISITE`, email: `contact@visite-${RUN}.example`, source: "Test d'intégration" }).select("id").single());
  prospectId = p.id;
  const r = await must(admin.from("outreach_recipients").insert({ campaign_id: campaignId, prospect_id: p.id, email: `contact@visite-${RUN}.example`, score: 80, reasons: [], status: "SENT", sent_at: days(-3), sequence_step: 2 }).select("id").single());
  recipientId = r.id;
  token = recipientToken(r.id);
});
afterAll(async () => {
  await admin.from("outreach_campaigns").delete().eq("id", campaignId);
  await admin.from("outreach_prospects").delete().eq("id", prospectId);
  await cleanup();
});

describe("visite de la fiche depuis une campagne", () => {
  it("lien ouvert avec un navigateur ordinaire, trois jours après l'envoi : redirigé, rien de compté, client non dérangé", async () => {
    const res = await openLink(new Request(`http://localhost/api/outreach/c/${token}?p=1`, { headers: { "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/143.0 Safari/537.36" } }), { params: Promise.resolve({ token }) });
    expect(res.headers.get("location")).toContain(`/entreprises/${slug}?`);
    expect(res.headers.get("set-cookie")).toContain("lp_prospection=");
    expect(await clickedAt()).toBeNull();
    expect(await clicks()).toBe(0);
    expect(await alerts()).toHaveLength(0);
  });

  it("autre page, ou jeton inconnu : rien", async () => {
    expect(await confirmCampaignVisit(token, "/entreprises/une-autre")).toBe(false);
    expect(await confirmCampaignVisit(token, "/opportunites")).toBe(false);
    expect(await confirmCampaignVisit("faux", `/entreprises/${slug}`)).toBe(false);
    expect(await clicks()).toBe(0);
  });

  it("vraie personne vue sur la fiche : comptée une fois, client prévenu une fois", async () => {
    expect(await confirmCampaignVisit(token, `/entreprises/${slug}`)).toBe(true);
    expect(await confirmCampaignVisit(token, `/entreprises/${slug}`)).toBe(false);
    expect(await clickedAt()).not.toBeNull();
    expect(await clicks()).toBe(1);
    const list = await alerts();
    expect(list).toHaveLength(1);
    expect(list[0].title).toContain("a regardé votre fiche");
  });

  it("bilan des campagnes : entreprise contactée et visite comptées pour ce client, fonction fermée au public", async () => {
    const { data } = await admin.rpc("campaign_results");
    expect(data?.find((r) => r.slug === companySlug)).toMatchObject({ presented: 1, visits: 1, useful: 0, handled: 0, refused: 0 });
    const { error } = await anon().rpc("campaign_results");
    expect(error).not.toBeNull();
  });
});
