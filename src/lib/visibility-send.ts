import { mainSector } from "@/lib/sector-families";
import { priorityBuyers } from "@/lib/priority-buyers";
import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { loadSettings } from "@/lib/outreach/data";
import type { PresentedCompany } from "@/lib/outreach/data";
import { logServerError } from "@/lib/errors";
import { senderPerson } from "@/lib/outreach/sender-person";
import { prettyName } from "@/lib/outreach/names";
import { startOfParisDay } from "@/lib/outreach/pipeline";
import { allRows } from "@/lib/supabase/all-rows";

type Db = ReturnType<typeof createAdminClient>;
/** Une entreprise déjà contactée ne l'est plus jamais par une nouvelle campagne (seules les relances de la séquence). */
const NEVER_AGAIN_DAYS = 36500;
/** Séquence lemlist : relance 3 jours après le premier e-mail, dernier message 4 jours après la relance. */
const FOLLOW_UP_AFTER_DAYS: Record<number, number> = { 1: 3, 2: 4 };
/**
 * Relances par jour et par campagne : 2 fois le nombre de nouvelles entreprises (chacune reçoit au plus 2 relances).
 * C'est le rythme normal ; après un week-end ou une pause, les relances en retard s'étalent au lieu de partir d'un coup.
 */
export const followUpsPerDay = (daily: number) => 2 * Math.max(1, Math.min(300, Math.round(daily)));
const parisDay = (d = new Date()) => d.toLocaleDateString("sv-SE", { timeZone: "Europe/Paris" });

/**
 * Offre « Visibilité » (entreprise) : complète chaque jour les présentations faites dans l'espace des
 * entreprises inscrites par des e-mails aux entreprises de la base de prospection qui correspondent au
 * ciblage, jusqu'au nombre quotidien choisi. Les e-mails passent par la file d'envoi de l'Outreach
 * (désinscription, liste d'opposition, délai entre deux contacts, limites d'envoi, pause du week-end) ;
 * rien ne part pour une offre qui n'est pas en cours (arrêtée ou terminée).
 */
const MAX_BOUNCE = 0.02;

/** Part d'adresses en erreur définitive sur les 7 derniers jours (0 tant que moins de 100 envois). */
export async function bounceRate(db: Db, campaignId: string): Promise<number> {
  const since = new Date(Date.now() - 7 * 86_400_000).toISOString();
  const [{ count: sent }, { data: failed }] = await Promise.all([
    db.from("outreach_events").select("id", { count: "exact", head: true }).eq("campaign_id", campaignId).eq("type", "SENT").gte("created_at", since),
    db.from("outreach_events").select("meta").eq("campaign_id", campaignId).eq("type", "FAILED").gte("created_at", since).limit(5000),
  ]);
  const bounced = (failed ?? []).filter((f) => (f.meta as { permanent?: boolean } | null)?.permanent).length;
  return (sent ?? 0) < 100 ? 0 : bounced / (sent ?? 1);
}

/** Méthode lemlist : peu d'e-mails, mais ciblés. Par client et par jour : 50 nouvelles entreprises au plus. */
/** Plafond par campagne et par jour (le volume choisi par le client : 20, 50 ou 100). */
export const BOOST_NEW_PER_DAY = 100;

export async function queueBoostPresentations(db: Db = createAdminClient()) {
  const settings = await loadSettings(db);
  const today = parisDay();
  const { data: all } = await db.from("visibility_boosts").select("*").eq("status", "ACTIVE").eq("target", "COMPANY").gt("daily_presentations", 0).limit(50);
  // Envoi automatique, sans validation manuelle : l'annonce est contrôlée à la saisie ; une annonce refusée par l'équipe n'est pas utilisée
  const boosts = all ?? [];
  let queued = 0;
  // Budget commun à toutes les campagnes (forfait Resend : 50 000 e-mails par mois, autres e-mails du site compris).
  // Les campagnes qui ont le moins reçu aujourd'hui passent en premier, pour un partage équitable.
  // Méthode lemlist : un volume maîtrisé, étalé aux heures de bureau, plutôt qu'une rafale (réputation de l'adresse d'envoi)
  const budget = Number(process.env.VISIBILITY_DAILY_BUDGET ?? 1000);
  const since = new Date(Date.now() - 2 * 86_400_000).toISOString();
  const recent = await allRows((x, y) => db.from("boost_presentations").select("boost_id, created_at").gte("created_at", since).order("created_at", { ascending: false }).order("id").range(x, y));
  const todayBy = new Map<string, number>();
  for (const r of recent) if (parisDay(new Date(r.created_at)) === today) todayBy.set(r.boost_id, (todayBy.get(r.boost_id) ?? 0) + 1);
  let left = budget - [...todayBy.values()].reduce((t, n) => t + n, 0);
  const pickVariant = await variantPicker(db);
  boosts.sort((a, b) => (todayBy.get(a.id) ?? 0) / a.daily_presentations - (todayBy.get(b.id) ?? 0) / b.daily_presentations);
  for (const b of boosts) {
    try {
      const { data: pres } = await db.from("boost_presentations").select("created_at").eq("boost_id", b.id).gte("created_at", new Date(Date.now() - 2 * 86_400_000).toISOString());
      const doneToday = (pres ?? []).filter((p) => parisDay(new Date(p.created_at)) === today).length;
      // Campagne de l'offre (une seule), avec la fiche de l'entreprise présentée
      let { data: campaign } = await db.from("outreach_campaigns").select("id").eq("kind", "BOOST").eq("boost_id", b.id).maybeSingle();
      const { count: waiting } = campaign
        ? await db.from("outreach_recipients").select("id", { count: "exact", head: true }).eq("campaign_id", campaign.id).eq("sequence_step", 1).in("status", ["PENDING", "QUEUED", "SENDING"])
        : { count: 0 };
      // Relances d'abord (elles ne comptent pas comme de nouvelles entreprises présentées)
      // Relances : hors budget (le budget ne compte que les nouvelles entreprises, décision du 10/12)
      if (campaign) {
        const f = await queueFollowUps(db, campaign.id, followUpsPerDay(Math.min(b.daily_presentations, BOOST_NEW_PER_DAY)));
        if (f) await reopen(db, campaign.id);
        queued += f;
      }
      const room = Math.min(Math.min(b.daily_presentations, BOOST_NEW_PER_DAY) - doneToday - (waiting ?? 0), left);
      if (room <= 0) continue;
      // Garde-fou délivrabilité : plus de 2 % d'adresses en erreur sur les 7 derniers jours → pas de nouvelles entreprises
      if (campaign && (await bounceRate(db, campaign.id)) > MAX_BOUNCE) continue;
      if (!campaign) {
        const [{ data: co }, { data: prof }, { data: sectors }] = await Promise.all([
          db.from("companies").select("name, slug, city").eq("id", b.company_id).single(),
          db.from("company_profiles").select("tagline, description, sectors").eq("company_id", b.company_id).maybeSingle(),
          db.from("sectors").select("slug, label"),
        ]);
        const { data: requester } = b.requested_by ? await db.from("users").select("full_name").eq("id", b.requested_by).maybeSingle() : { data: null };
        const label = new Map((sectors ?? []).map((s) => [s.slug, s.label]));
        const presented: PresentedCompany = {
          name: co!.name,
          slug: co!.slug,
          city: co!.city,
          tagline: prof?.tagline ?? null,
          description: prof?.description ?? null,
          activities: (prof?.sectors ?? []).map((s) => label.get(s) ?? s).slice(0, 6),
          sectorSlug: mainSector(prof?.sectors),
          person: senderPerson(b.ad_signer, co!.name) ?? senderPerson(requester?.full_name, co!.name),
          proof: b.ad_status !== "REJECTED" ? b.ad_proof : null,
          freebie: b.ad_status !== "REJECTED" ? b.ad_offer : null,
          ...(b.ad_status !== "REJECTED" && b.ad_title
            ? { headline: b.ad_title, points: b.ad_points ?? [], description: b.ad_text ?? prof?.description ?? null }
            : {}),
        };
        const { data: created, error } = await db
          .from("outreach_campaigns")
          .insert({
            campaign_date: today,
            kind: "BOOST",
            boost_id: b.id,
            status: "VALIDATED",
            dry_run: settings.dry_run,
            min_score: 0,
            subject_template: `${co!.name} souhaite travailler avec {entreprise}`,
            intro_template: JSON.stringify(presented),
            updated_at: new Date().toISOString(),
          })
          .select("id")
          .single();
        if (error) throw error;
        campaign = created;
      }
      // Zone choisie par le client : strictement respectée (jamais d'envoi hors de ses départements ou régions,
      // demande de RC Services le 07/12). Sans zone choisie : son département, puis sa région, jamais toute la France.
      const t = (b.targeting ?? {}) as { departments?: string[]; regions?: string[]; sectors?: string[]; nafs?: string[] };
      // Acheteurs prioritaires choisis automatiquement d'après le métier du client (sauf s'il a choisi lui-même ses secteurs cibles)
      if (!t.nafs?.length && !t.sectors?.length) {
        const { data: prof } = await db.from("company_profiles").select("sectors, tagline, description").eq("company_id", b.company_id).maybeSingle();
        const nafs = priorityBuyers(prof?.sectors, [prof?.tagline, prof?.description, b.ad_title, b.ad_text].filter(Boolean).join(" "));
        if (nafs.length) {
          await db.from("visibility_boosts").update({ targeting: { ...(b.targeting as object), nafs, nafs_auto: true } }).eq("id", b.id);
          t.nafs = nafs;
        }
      }
      const maxWiden = (t.departments?.length ?? 0) + (t.regions?.length ?? 0) > 0 ? 0 : 1;
      const picks: { id: string; email: string }[] = [];
      for (let widen = 0; widen <= maxWiden && picks.length < room; widen++) {
        const { data, error } = await db.rpc("boost_pick_prospects", { p_boost_id: b.id, p_limit: room, p_min_days: NEVER_AGAIN_DAYS, p_widen: widen });
        if (error) throw error;
        const seen = new Set(picks.map((p) => p.id));
        for (const p of data ?? []) if (picks.length < room && !seen.has(p.id)) picks.push(p);
      }
      if (!picks.length) continue;
      const { data: co } = await db.from("companies").select("name").eq("id", b.company_id).single();
      const { data: names } = await db.from("outreach_prospects").select("id, name").in("id", picks.map((p) => p.id));
      const nameOf = new Map((names ?? []).map((n) => [n.id, n.name]));
      const rows = picks.map((p) => ({
        campaign_id: campaign!.id,
        prospect_id: p.id,
        email: p.email,
        score: 100,
        reasons: ["Ciblage choisi par l'entreprise présentée"],
        status: "PENDING",
        variant: pickVariant(),
        subject: `${co?.name ? prettyName(co.name) : "Une entreprise"} pour ${nameOf.get(p.id) ? prettyName(nameOf.get(p.id)) : "votre entreprise"}`.slice(0, 200),
      }));
      const { error: insErr } = await db.from("outreach_recipients").upsert(rows, { onConflict: "campaign_id,prospect_id", ignoreDuplicates: true });
      if (insErr) throw insErr;
      await reopen(db, campaign!.id);
      queued += rows.length;
      left -= rows.length;
    } catch (e) {
      logServerError(`visibility emails ${b.id}`, e);
    }
  }
  return { emails_en_file: queued };
}

/**
 * Relances de la séquence (méthode lemlist) : étape 2 trois jours après le premier e-mail, étape 3 quatre jours
 * plus tard. Arrêt dès que l'entreprise a agi (fiche ouverte, demande de mise en relation, message) ou s'est
 * désinscrite ; la liste d'opposition est revérifiée au moment de l'envoi.
 */
/**
 * La campagne d'une offre active repasse « à envoyer » dès qu'on lui ajoute des e-mails : terminée (SENT)
 * ou annulée lors d'une pause de l'offre (CANCELLED), sinon les e-mails resteraient en attente sans partir.
 */
export async function reopen(db: Db, campaignId: string) {
  await db.from("outreach_campaigns").update({ status: "VALIDATED", updated_at: new Date().toISOString() }).eq("id", campaignId).in("status", ["SENT", "SIMULATED", "CANCELLED"]);
}

export async function queueFollowUps(db: Db, campaignId: string, perDay: number): Promise<number> {
  let n = 0;
  // Relances déjà en file ou parties aujourd'hui : elles comptent dans la limite du jour
  const { count: already, error: countError } = await db
    .from("outreach_recipients")
    .select("id", { count: "exact", head: true })
    .eq("campaign_id", campaignId)
    .in("sequence_step", [2, 3])
    .or(`status.in.(PENDING,QUEUED,SENDING),and(status.eq.SENT,sent_at.gte.${startOfParisDay()})`);
  if (countError) {
    logServerError(`visibility follow-ups count ${campaignId}`, countError);
    return 0;
  }
  const max = perDay - (already ?? 0);
  // Seulement les e-mails récents : pas de relance d'un premier contact vieux de plusieurs semaines
  const notOlder = new Date(Date.now() - 14 * 86_400_000).toISOString();
  // Relances seulement pour les premiers e-mails envoyés avec le ciblage précis (à partir du 11/12/2026) :
  // les anciens envois, moins bien ciblés, ne sont jamais relancés (décision du 10/12).
  const since = notOlder > SEQUENCE_SINCE ? notOlder : SEQUENCE_SINCE;
  // Jamais de relance hors de la zone choisie par le client (anciens premiers e-mails d'avant le ciblage strict)
  const { data: camp } = await db.from("outreach_campaigns").select("boost:visibility_boosts(targeting)").eq("id", campaignId).maybeSingle();
  const deps = (((camp?.boost as { targeting?: { departments?: string[] } } | null)?.targeting?.departments) ?? []).map(String);
  const depOf = (cp: string | null | undefined) => {
    const c = (cp ?? "").replace(/\s/g, "");
    if (!/^\d{5}$/.test(c) && !/^2[AB]\d{3}$/i.test(c)) return "";
    if (c.startsWith("97") || c.startsWith("98")) return c.slice(0, 3);
    if (c.startsWith("20")) return Number(c) < 20200 ? "2A" : "2B";
    return c.slice(0, 2);
  };
  for (const step of [2, 1]) {
    if (n >= max) break;
    const before = new Date(Date.now() - FOLLOW_UP_AFTER_DAYS[step] * 86_400_000).toISOString();
    const { data: due } = await db
      .from("outreach_recipients")
      .select("id, prospect:outreach_prospects(postal_code, department_code)")
      .eq("campaign_id", campaignId)
      .eq("status", "SENT")
      .eq("sequence_step", step)
      .lt("sent_at", before)
      .gt("sent_at", notOlder)
      .gt("created_at", since)
      .is("clicked_at", null)
      .is("converted_at", null)
      .is("unsubscribed_at", null)
      .is("replied_at", null)
      .order("sent_at")
      .limit(max - n);
    if (!due?.length) continue;
    // Contact indisponible (réponse automatique d'absence dans les 7 derniers jours) : pas de relance pour l'instant
    const { data: away } = await db
      .from("outreach_events")
      .select("recipient_id")
      .eq("type", "AUTO_REPLY")
      .gt("created_at", new Date(Date.now() - 7 * 86_400_000).toISOString())
      .in("recipient_id", due.map((d) => d.id));
    const awaySet = new Set((away ?? []).map((a) => a.recipient_id));
    const inZone = (d: (typeof due)[number]) => {
      // Même règle que le choix des entreprises : le département connu, sinon le code postal
      const p = d.prospect as { postal_code?: string | null; department_code?: string | null } | null;
      return !deps.length || deps.includes(p?.department_code || depOf(p?.postal_code));
    };
    const ready = due.filter((d) => !awaySet.has(d.id) && inZone(d));
    if (!ready.length) continue;
    const { data, error } = await db
      .from("outreach_recipients")
      .update({ status: "PENDING", sequence_step: step + 1, priority: 1, attempts: 0, updated_at: new Date().toISOString() })
      .in("id", ready.map((d) => d.id))
      .eq("status", "SENT")
      .select("id");
    if (error) logServerError(`visibility follow-ups ${campaignId}`, error);
    n += data?.length ?? 0;
  }
  return n;
}

const SEQUENCE_SINCE = "2026-12-10T23:00:00.000Z";

/**
 * Test de deux versions d'objet (méthode lemlist). Moitié A, moitié B ; dès que chaque version a été envoyée
 * au moins 150 fois sur les 30 derniers jours et que l'une obtient nettement plus de retours (fiche ouverte,
 * réponse, mise en relation), toutes les nouvelles entreprises reçoivent la gagnante.
 */
async function variantPicker(db: Db): Promise<() => 1 | 2> {
  const since = new Date(Date.now() - 30 * 86_400_000).toISOString();
  const data = await allRows((x, y) =>
    db
      .from("outreach_recipients")
      .select("variant, clicked_at, replied_at, refused_at, converted_at")
      .not("variant", "is", null)
      .eq("sequence_step", 1)
      .gte("sent_at", since)
      .order("sent_at")
      .order("id")
      .range(x, y),
  );
  const stat = { 1: { n: 0, ok: 0 }, 2: { n: 0, ok: 0 } } as Record<1 | 2, { n: number; ok: number }>;
  for (const r of data) {
    const v = r.variant === 2 ? 2 : 1;
    stat[v].n++;
    if (r.clicked_at || (r.replied_at && !r.refused_at) || r.converted_at) stat[v].ok++;
  }
  const winner = abWinner(stat);
  let i = 0;
  return () => winner ?? ((i++ % 2) + 1 as 1 | 2);
}

export function abWinner(stat: Record<1 | 2, { n: number; ok: number }>): 1 | 2 | null {
  if (stat[1].n < 150 || stat[2].n < 150) return null;
  const r1 = stat[1].ok / stat[1].n;
  const r2 = stat[2].ok / stat[2].n;
  if (r1 >= r2 * 1.3 && stat[1].ok >= 5) return 1;
  if (r2 >= r1 * 1.3 && stat[2].ok >= 5) return 2;
  return null;
}
