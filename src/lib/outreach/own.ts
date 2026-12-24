import "server-only";
import type { createAdminClient } from "@/lib/supabase/admin";
import { loadSettings } from "@/lib/outreach/data";
import { queueFollowUps, reopen } from "@/lib/visibility-send";
import { isCampaignPauseDay } from "@/lib/weekend";
import { startOfParisDay } from "@/lib/outreach/pipeline";
import { OWN_KEY, ownDaily, ownHold, ownNextDaily, ownSetting } from "@/lib/outreach/own-setting";
import { sendingHealth, syncComplaints } from "@/lib/outreach/sending-health";

type Db = ReturnType<typeof createAdminClient>;

const parisDay = (d = new Date()) => d.toLocaleDateString("sv-SE", { timeZone: "Europe/Paris" });

export type OwnStats = { contactees: number; anciennes: number; relances: number; clics: number; reponses: number; refus: number; inscrits: number; desinscrits: number };

/**
 * Règle d'arrêt annoncée au fondateur : on n'insiste pas si ça ne marche pas ou si ça dérange. Plus de 1 % de
 * désinscriptions (dès 200 entreprises), ou moins de 2 inscriptions pour 300 entreprises dont la séquence est terminée
 * (contactées il y a plus de 10 jours). Les rebonds et les plaintes, eux, mettent en pause (voir ownHold).
 */
export function ownStopReason(s: Pick<OwnStats, "contactees" | "anciennes" | "inscrits" | "desinscrits">): string | null {
  if (s.contactees >= 200 && s.desinscrits / s.contactees > 0.01) return "trop de désinscriptions (plus de 1 %)";
  if (s.anciennes >= 300 && s.inscrits < 2) return "moins de 2 inscriptions pour 300 entreprises contactées";
  return null;
}

export async function ownStats(db: Db, campaignId: string): Promise<OwnStats> {
  const n = async (f: (q: ReturnType<typeof base>) => PromiseLike<{ count: number | null }>) => (await f(base())).count ?? 0;
  const base = () => db.from("outreach_recipients").select("id", { count: "exact", head: true }).eq("campaign_id", campaignId).not("sent_at", "is", null);
  const [contactees, anciennes, relances, clics, reponses, refus, inscrits, desinscrits] = await Promise.all([
    n((q) => q),
    n((q) => q.lt("created_at", new Date(Date.now() - 10 * 86_400_000).toISOString())),
    n((q) => q.gt("sequence_step", 1)),
    n((q) => q.not("clicked_at", "is", null)),
    n((q) => q.not("replied_at", "is", null).is("refused_at", null)),
    n((q) => q.not("refused_at", "is", null)),
    n((q) => q.not("signed_up_at", "is", null)),
    n((q) => q.not("unsubscribed_at", "is", null)),
  ]);
  return { contactees, anciennes, relances, clics, reponses, refus, inscrits, desinscrits };
}

const ownCampaign = async (db: Db) => (await db.from("outreach_campaigns").select("id").eq("kind", "OWN").order("created_at").limit(1).maybeSingle()).data;

/** Résumé pour le rapport du jour (null tant que cette prospection n'a jamais été réglée). */
export async function ownReport(db: Db) {
  const s = await ownSetting(db);
  if (s.enabled === undefined) return null;
  const c = await ownCampaign(db);
  const etat = !s.enabled
    ? `arrêtée${s.paused_reason ? ` : ${s.paused_reason}` : ""}`
    : s.starts_on && parisDay() < s.starts_on
      ? `programmée, premier envoi le ${s.starts_on}`
      : `en cours, ${s.daily} nouvelles entreprises par jour ouvré`;
  return { etat, ...(c ? await ownStats(db, c.id) : {}) };
}

/**
 * Prépare la prospection du jour : relances dues, puis nouvelles entreprises jamais contactées, chacune avec un marché
 * ouvert dans son métier et son département (own_pick_prospects). L'envoi passe par la file commune.
 */
export async function queueOwnProspecting(db: Db) {
  const s = await ownSetting(db);
  if (!s.enabled && !s.paused_reason) return { skipped: "non activée" };
  if (isCampaignPauseDay()) return { skipped: "week-end ou jour de fête" };
  await syncComplaints(db);
  let daily = ownDaily(s);
  let campaign = await ownCampaign(db);
  let relances = 0;
  if (campaign) {
    relances = await queueFollowUps(db, campaign.id, 200);
    if (relances) await reopen(db, campaign.id);
  }
  if (!daily) return { relances, skipped: s.enabled ? "pas encore commencée" : s.paused_reason };
  const health = await sendingHealth();
  if (ownHold(health)) return { relances, skipped: "en pause : trop de rebonds ou de plaintes sur 7 jours" };
  if (campaign) {
    const stats = await ownStats(db, campaign.id);
    const reason = ownStopReason(stats);
    if (reason) {
      await db.from("platform_settings").update({ value: { ...s, enabled: false, paused_reason: reason, paused_at: new Date().toISOString() } }).eq("key", OWN_KEY);
      return { relances, skipped: reason };
    }
    const up = ownNextDaily(s, stats, health);
    if (up) {
      s.daily = up;
      await db.from("platform_settings").update({ value: s }).eq("key", OWN_KEY);
      daily = ownDaily(s);
    }
  }
  if (!campaign) {
    const settings = await loadSettings(db);
    const { data, error } = await db
      .from("outreach_campaigns")
      .insert({ campaign_date: parisDay(), kind: "OWN", status: "VALIDATED", dry_run: settings.dry_run, min_score: 0, subject_template: "Marché ouvert dans votre métier", intro_template: "" })
      .select("id")
      .single();
    if (error) throw error;
    campaign = data;
  }
  const mine = () => db.from("outreach_recipients").select("id", { count: "exact", head: true }).eq("campaign_id", campaign!.id).eq("sequence_step", 1);
  const [{ count: sent }, { count: waiting }] = await Promise.all([mine().eq("status", "SENT").gte("sent_at", startOfParisDay()), mine().in("status", ["PENDING", "QUEUED", "SENDING"])]);
  const room = daily - (sent ?? 0) - (waiting ?? 0);
  if (room <= 0) return { relances, nouvelles: 0 };
  const { data: picks, error } = await db.rpc("own_pick_prospects", { p_limit: room, p_per_offer: 5 });
  if (error) throw error;
  const byProspect = new Map((picks ?? []).map((p) => [p.prospect_id, p]));
  let nouvelles = 0;
  for (let i = 0; i < (picks ?? []).length; i += 100) {
    // Entreprise déjà ajoutée par un passage simultané : ignorée
    const { data: added, error: e1 } = await db
      .from("outreach_recipients")
      .upsert(
        picks!.slice(i, i + 100).map((p) => ({ campaign_id: campaign!.id, prospect_id: p.prospect_id, email: p.email, score: 100, reasons: [`Marché ouvert dans son métier (${p.trade}) et son département`], status: "EXCLUDED", sequence_step: 1 })),
        { onConflict: "campaign_id,prospect_id", ignoreDuplicates: true },
      )
      .select("id, prospect_id");
    if (e1) throw e1;
    if (!added?.length) continue;
    // Prêtes à partir seulement une fois le marché rattaché : jamais d'e-mail sans annonce
    const { error: e2 } = await db.from("outreach_recipient_opportunities").insert(added.map((r) => ({ recipient_id: r.id, opportunity_id: byProspect.get(r.prospect_id)!.opportunity_id, score: 100, position: 0 })));
    if (e2) throw e2;
    const { error: e3 } = await db.from("outreach_recipients").update({ status: "PENDING" }).in("id", added.map((r) => r.id));
    if (e3) throw e3;
    nouvelles += added.length;
  }
  if (nouvelles) await reopen(db, campaign.id);
  return { relances, nouvelles };
}
