/** Réponses aux campagnes : lues par le site, refus retirés des envois, vraies réponses transmises au client. */
import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { admin, cleanup, company, days, RUN, user } from "./helpers";
import { detectReplies } from "@/lib/outreach/replies";
import { recipientToken } from "@/lib/outreach/token";
import { openReturns, remindCampaignReturns } from "@/lib/campaign-returns";
import { campaignReport } from "@/lib/visibility-report";

const CURSOR = "private.outreach_replies_cursor";
const domain = `rep-${RUN}.example`;
let clientId = "";
let companyId = "";
let campaignId = "";
let boostId = "";
let savedCursor: unknown = null;
const prospects: string[] = [];

async function must<T>(q: PromiseLike<{ data: T; error: { message: string } | null }>): Promise<NonNullable<T>> {
  const { data, error } = await q;
  if (error || !data) throw new Error(error?.message ?? "aucune donnée");
  return data;
}
async function recipient(name: string, email: string) {
  const p = await must(admin.from("outreach_prospects").insert({ name: `IT ${RUN} ${name}`, email, source: "Test d'intégration" }).select("id").single());
  prospects.push(p.id);
  const r = await must(admin.from("outreach_recipients").insert({ campaign_id: campaignId, prospect_id: p.id, email, score: 80, reasons: [], status: "SENT", sent_at: new Date().toISOString(), sequence_step: 1 }).select("id").single());
  return r.id;
}
/** Boîte de réception simulée : une réponse reçue, le reste du réseau est coupé. */
function inbox(from: string, text: string, subject = "Re: Nettoyage à Brest") {
  const id = randomUUID();
  const real = globalThis.fetch;
  vi.stubGlobal("fetch", async (url: string | URL | Request, init?: RequestInit) => {
    const u = String(url instanceof Request ? url.url : url);
    if (u.includes("/emails/receiving?")) return Response.json({ data: [{ id, from, subject, created_at: new Date().toISOString() }] });
    if (u.includes(`/emails/receiving/${id}`)) return Response.json({ text, headers: {} });
    if (u.includes("api.resend.com")) return Response.json({ id: randomUUID() });
    return real(url, init);
  });
}
const state = async (id: string) => must(admin.from("outreach_recipients").select("status, sequence_step, replied_at").eq("id", id).single());

beforeAll(async () => {
  vi.stubEnv("RESEND_API_KEY", "re_test");
  vi.stubEnv("OUTREACH_WEEKEND_SENDS", "1");
  const c = await user("reponses");
  clientId = c.id;
  const co = await company(c.client, `Réponses ${RUN}`, "SUPPLIER");
  companyId = co;
  const boost = await must(admin.from("visibility_boosts").insert({ company_id: co, target: "COMPANY", status: "ACTIVE", duration_days: 30, starts_at: days(-1), ends_at: days(20) }).select("id").single());
  boostId = boost.id;
  const camp = await must(admin.from("outreach_campaigns").insert({ kind: "BOOST", boost_id: boost.id, status: "VALIDATED", campaign_date: new Date().toISOString().slice(0, 10), min_score: 0, subject_template: "x", intro_template: "{}" }).select("id").single());
  campaignId = camp.id;
  savedCursor = (await admin.from("platform_settings").select("value").eq("key", CURSOR).maybeSingle()).data?.value ?? null;
});
afterEach(async () => {
  vi.unstubAllGlobals();
  await admin.from("platform_settings").delete().eq("key", CURSOR);
});
afterAll(async () => {
  vi.unstubAllEnvs();
  if (savedCursor) await admin.from("platform_settings").upsert({ key: CURSOR, value: savedCursor as never });
  await admin.from("outreach_campaigns").delete().eq("id", campaignId);
  if (prospects.length) await admin.from("outreach_prospects").delete().in("id", prospects);
  await admin.from("outreach_suppressions").delete().ilike("value", `%${domain}`);
  await cleanup();
});

describe("réponses aux campagnes", () => {
  it("refus : adresse retirée des envois, client non dérangé", async () => {
    const id = await recipient("Refus", `contact@a.${domain}`);
    inbox(`contact@a.${domain}`, "Bonjour, nous ne souhaitons pas changer de partenaire pour le moment.");
    expect(await detectReplies(admin)).toEqual({ replies: 1, auto: 0 });
    expect((await state(id)).replied_at).not.toBeNull();
    expect(await must(admin.from("outreach_suppressions").select("value").eq("value", `contact@a.${domain}`))).toHaveLength(1);
    expect(await must(admin.from("notifications").select("id").eq("user_id", clientId).eq("type", "campaign_reply"))).toHaveLength(0);
    // Bilan du client : un refus n'est jamais annoncé comme « une entreprise vous a répondu »
    expect((await must(admin.from("outreach_recipients").select("refused_at").eq("id", id).single())).refused_at).not.toBeNull();
    const { error } = await admin.from("boost_presentations").insert({ boost_id: boostId, prospect_id: prospects[prospects.length - 1]!, channel: "PROSPECT" });
    expect(error).toBeNull();
    const report = await campaignReport(admin, { id: boostId, company_id: companyId, starts_at: days(-1) });
    expect(report.presented).toHaveLength(1);
    expect(report.replies).toEqual([]);
    expect(report.messages).toBe(0);
    expect(report.funnel?.replied).toBe(0);
  });
  it("numéro à appeler : transmis au client, sans second e-mail à l'entreprise", async () => {
    const id = await recipient("Appel", `contact@b.${domain}`);
    inbox(`contact@b.${domain}`, "Bonjour, vous pouvez prendre contact avec Monsieur Martin au 0600000024.\n\nCordialement");
    expect((await detectReplies(admin)).replies).toBe(1);
    expect(await state(id)).toMatchObject({ status: "SENT", sequence_step: 1 });
    const [n] = await must(admin.from("notifications").select("body").eq("user_id", clientId).eq("type", "campaign_reply"));
    expect(n.body).toContain("06 00 00 00 24");
    // Le retour devient une tâche dans l'espace du client, avec le numéro
    const [todo] = await openReturns(admin, companyId);
    expect(todo).toMatchObject({ kind: "REPLY", phone: "06 00 00 00 24", email: `contact@b.${domain}` });
    expect(todo.quote).toContain("Monsieur Martin");
  });
  it("sans suite : deux rappels au plus, plus rien une fois traité", async () => {
    const mails = async () => (await must(admin.from("email_outbox").select("subject").eq("user_id", clientId).eq("template", "campaign_return"))).length;
    const due = () => admin.from("company_contacts").update({ remind_at: days(-1) }).eq("company_id", companyId).is("handled_at", null);
    await remindCampaignReturns(admin);
    expect(await mails()).toBe(0); // trop tôt
    for (const n of [1, 2, 2]) {
      await due();
      await remindCampaignReturns(admin);
      expect(await mails()).toBe(n);
    }
    await admin.from("company_contacts").update({ handled_at: new Date().toISOString(), outcome: "TALKED" }).eq("company_id", companyId);
    expect(await openReturns(admin, companyId)).toHaveLength(0);
  });
  it("intérêt sans numéro : la page de mise en relation part", async () => {
    const id = await recipient("Oui", `contact@c.${domain}`);
    inbox(`contact@c.${domain}`, "Oui, volontiers.");
    expect((await detectReplies(admin)).replies).toBe(1);
    expect(await state(id)).toMatchObject({ status: "PENDING", sequence_step: 4 });
  });
  it("intérêt avec un numéro en signature : le client appelle, pas de page automatique", async () => {
    const id = await recipient("Signature", `contact@s.${domain}`);
    inbox(`contact@s.${domain}`, "Oui pourquoi pas.\nBonne journée,\nAlix MARTIN\n0600000025");
    expect((await detectReplies(admin)).replies).toBe(1);
    expect(await state(id)).toMatchObject({ status: "SENT", sequence_step: 1 });
    expect((await openReturns(admin, companyId))[0]).toMatchObject({ phone: "06 00 00 00 25" });
  });
  it("un collègue répond depuis une autre adresse : retrouvé par le message cité, sinon par le domaine", async () => {
    const cited = await recipient("Cité", `contact@d.${domain}`);
    inbox("collegue@autre-domaine.example", `Stop\n\n> Ne plus recevoir de messages : https://www.linkprob2b.com/desinscription/${recipientToken(cited)}`);
    expect((await detectReplies(admin)).replies).toBe(1);
    expect((await state(cited)).replied_at).not.toBeNull();
    expect(await must(admin.from("outreach_suppressions").select("value").eq("value", `contact@d.${domain}`))).toHaveLength(1);
    await admin.from("outreach_suppressions").delete().eq("value", "collegue@autre-domaine.example");
    await admin.from("platform_settings").delete().eq("key", CURSOR);

    const byDomain = await recipient("Domaine", `info@e.${domain}`);
    inbox(`Alix <alix@e.${domain}>`, "Quels sont vos tarifs ?");
    expect((await detectReplies(admin)).replies).toBe(1);
    expect((await state(byDomain)).replied_at).not.toBeNull();
  });
  it("inconnu ou messagerie grand public sans message cité : ignoré", async () => {
    await recipient("Gmail", `it-${RUN}-x@gmail.com`);
    inbox(`it-${RUN}-y@gmail.com`, "Stop");
    expect(await detectReplies(admin)).toEqual({ replies: 0, auto: 0 });
  });
});
