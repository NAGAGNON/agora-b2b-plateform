"use server";

import { mainSector } from "@/lib/sector-families";
import { buyerAdvice } from "@/lib/campaign-advice";
import { DAILY_PRESENTATION_CAP, type PlanCode } from "@/lib/billing/plans";
import { freeLaunch } from "@/lib/billing/entitlements";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { redirect } from "next/navigation";
import { boostCheckout, boostPaymentOpen, closeBoostCheckout } from "@/lib/billing/boost-checkout";
import { requireCompany, requireStaff } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { logServerError } from "@/lib/errors";
import { rateLimit } from "@/lib/rate-limit";
import { AD_LIMITS, CHOOSABLE_DAILY, DURATION_OPTIONS, FEATURED_OPTIONS, OBJECTIVES, adIssues, boostPriceWithIncluded, type Daily, type Duration, type Featured } from "@/lib/visibility";
import { includedPresentationsLeft } from "@/lib/visibility-credit";
import { SECTOR_PROFILES } from "@/lib/outreach/profiles";
import { createAdminClient } from "@/lib/supabase/admin";
import type { ActionResult } from "@/lib/validation";

const schema = z
  .object({
    target: z.string().min(1),
    daily: z.coerce.number().refine((v) => (CHOOSABLE_DAILY as readonly number[]).includes(v), "Choix invalide"),
    featured: z.coerce.number().refine((v) => (FEATURED_OPTIONS as readonly number[]).includes(v), "Choix invalide"),
    duration: z.coerce.number().refine((v) => (DURATION_OPTIONS as readonly number[]).includes(v), "Choix invalide"),
  })
  .refine((v) => v.daily > 0 || v.featured > 0, { message: "Choisissez au moins des présentations ou une mise en avant." });

/** Ciblage choisi (métiers, régions, tailles, types d'entreprise), valeurs limitées et contrôlées. */
function readTargeting(fd: FormData) {
  const list = (k: string, re: RegExp, max = 40) => [...new Set(fd.getAll(k).map(String).filter((v) => re.test(v)))].slice(0, max);
  const sectors = list("t_sector", /^[a-z0-9-]{2,60}$/);
  return {
    sectors,
    // Codes NAF de ces métiers : la plupart des entreprises de la base ont un code NAF, pas de métier enregistré
    nafs: [...new Set(sectors.flatMap((s) => SECTOR_PROFILES[s]?.naf ?? []))],
    regions: list("t_region", /^[\p{L} '-]{2,60}$/u),
    // Départements (outre-mer sur 3 chiffres : 971, 972…)
    departments: list("t_department", /^(\d{2}|2A|2B|97\d)$/, 30),
    sizes: list("t_size", /^(INDEPENDANT|TPE|PME|ETI|GE)$/),
    kinds: list("t_kind", /^(SUPPLIER|BUYER|BOTH)$/),
  };
}

const payerOf = (s: Awaited<ReturnType<typeof requireCompany>>) => ({ companyId: s.activeCompany.company.id, companyName: s.activeCompany.company.name, email: s.email, userId: s.userId });

/** Aperçu : nombre d'entreprises inscrites correspondant au ciblage (aucune donnée nominative). */
export async function boostAudience(targeting: { sectors?: string[]; regions?: string[]; departments?: string[]; sizes?: string[]; kinds?: string[] }): Promise<{ members: number; prospects: number }> {
  const session = await requireCompany("/dashboard/visibilite");
  const fd = new FormData();
  for (const [k, vals] of Object.entries({ t_sector: targeting.sectors, t_region: targeting.regions, t_department: targeting.departments, t_size: targeting.sizes, t_kind: targeting.kinds }))
    for (const v of vals ?? []) fd.append(k, v);
  const { data } = await (await createClient()).rpc("boost_audience", { p_company_id: session.activeCompany.company.id, p_targeting: readTargeting(fd) });
  const d = (data ?? {}) as { members?: number; prospects?: number };
  return { members: Number(d.members ?? 0), prospects: Number(d.prospects ?? 0) };
}

/** Demande de visibilité (administrateur de l'entreprise) : démarre aussitôt pendant la phase gratuite. */
export async function requestBoost(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const parsed = schema.safeParse({ target: fd.get("target"), daily: fd.get("daily"), featured: fd.get("featured"), duration: fd.get("duration") });
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Choix invalide." };
  const session = await requireCompany("/dashboard/visibilite");
  if (session.activeCompany.role !== "COMPANY_ADMIN") return { ok: false, error: "Seul un administrateur de l'entreprise peut faire cette demande." };
  if (!(await rateLimit("visibility-request", 10, 3600))) return { ok: false, error: "Trop de demandes. Réessayez plus tard." };
  const { target, daily, featured, duration } = parsed.data;
  // Campagne (entreprise) : objectif et annonce rédigée par l'entreprise, relue par l'équipe avant le 1er e-mail
  const objective = OBJECTIVES.some((o) => o.value === fd.get("objective")) ? String(fd.get("objective")) : null;
  const clean = (v: FormDataEntryValue | null, max: number) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
  const ad = {
    title: clean(fd.get("ad_title"), AD_LIMITS.title),
    points: fd.getAll("ad_point").map((v) => clean(v, AD_LIMITS.point)).filter(Boolean).slice(0, 3),
    text: clean(fd.get("ad_text"), AD_LIMITS.text),
  };
  // Signature et réalisation concrète (méthode lemlist), relues par l'équipe avec l'annonce
  const signer = clean(fd.get("ad_signer"), 60);
  const proof = clean(fd.get("ad_proof"), 140).replace(/\.$/, "");
  const freebie = clean(fd.get("ad_offer"), 100).replace(/\.$/, "");
  const withAd = target === "COMPANY" && ad.title.length >= 5;
  if (withAd) {
    const issues = adIssues({ ...ad, points: [...ad.points, ...(proof ? [proof] : []), ...(freebie ? [freebie] : []), ...(signer ? [signer] : [])] });
    if (issues.length) return { ok: false, error: issues[0] };
  }
  const need = target !== "COMPANY";
  const supabase = await createClient();
  const companyId = session.activeCompany.company.id;
  const read = need ? null : readTargeting(fd);
  // Aucun métier choisi : on vise ceux qui achètent le service de l'entreprise (jamais « toutes les entreprises »)
  if (read && read.sectors.length === 0) {
    const { data: own } = await supabase.from("company_profiles").select("sectors").eq("company_id", companyId).maybeSingle();
    const advice = buyerAdvice(mainSector(own?.sectors));
    if (advice) {
      read.sectors = advice.sectors;
      read.nafs = [...new Set(advice.sectors.flatMap((s) => SECTOR_PROFILES[s]?.naf ?? []))];
    }
  }
  const targeting = read ?? {};
  // Présentations incluses dans l'abonnement (Pro / Business) : déduites du prix
  const credit = await includedPresentationsLeft(companyId);
  // Limite par jour, toutes campagnes en cours confondues (pendant le lancement : formule Business offerte)
  const cap = (await freeLaunch()) ? DAILY_PRESENTATION_CAP.BUSINESS : (DAILY_PRESENTATION_CAP[credit.plan as PlanCode] ?? DAILY_PRESENTATION_CAP.FREE);
  const { data: live } = await supabase.from("visibility_boosts").select("daily_presentations").eq("company_id", companyId).in("status", ["PENDING", "ACTIVE"]);
  const used = (live ?? []).reduce((t, b) => t + (b.daily_presentations ?? 0), 0);
  if (used + daily > cap)
    return { ok: false, error: used ? `Vos campagnes en cours contactent déjà ${used} entreprises par jour ; votre formule permet ${cap} au total. Choisissez ${Math.max(0, cap - used)} par jour au maximum pour cette nouvelle campagne.` : `Votre formule permet de contacter ${cap} entreprises par jour au maximum.` };
  const { price, covered } = boostPriceWithIncluded(daily as Daily, featured as Featured, duration as Duration, credit.left);
  const { data: boostId, error } = await supabase.rpc("request_visibility_boost", {
    p_company_id: companyId,
    p_target: need ? "NEED" : "COMPANY",
    p_opportunity_id: need ? target : null,
    p_daily: daily,
    p_featured_days: featured,
    p_duration_days: duration,
    p_price_ht: price,
    p_targeting: targeting,
  });
  if (error) {
    if (error.code === "P0001") return { ok: false, error: error.message };
    logServerError("visibility request", error);
    return { ok: false, error: "La demande n'a pas pu être enregistrée. Réessayez dans quelques instants." };
  }
  if (boostId && covered) await createAdminClient().from("visibility_boosts").update({ included_presentations: covered }).eq("id", boostId);
  if (boostId && (objective || withAd)) {
    await createAdminClient()
      .from("visibility_boosts")
      .update({
        objective,
        ...(withAd ? { ad_title: ad.title, ad_points: ad.points, ad_text: ad.text || null, ad_status: "PENDING_REVIEW", ad_signer: signer || null, ad_proof: proof || null, ad_offer: freebie || null } : {}),
      })
      .eq("id", boostId)
      .eq("company_id", companyId);
  }
  revalidatePath("/dashboard/visibilite");
  revalidatePath("/admin/visibilite");
  // Hors période offerte, la campagne attend son paiement (ou démarre aussitôt si l'abonnement la couvre)
  if (boostId && !(await freeLaunch())) {
    if (price >= 0.5 && !boostPaymentOpen(session.isStaff))
      return { ok: true, message: "Votre campagne est enregistrée. Le paiement en ligne ouvre très bientôt : vous pourrez la régler et la démarrer depuis cette page." };
    const pay = await boostCheckout(boostId, payerOf(session));
    if ("url" in pay) redirect(pay.url);
    if ("error" in pay) return { ok: true, message: `Votre campagne est enregistrée. ${pay.error}` };
  }
  return {
    ok: true,
    message: withAd
      ? "C'est parti : votre campagne a démarré. Votre annonce est relue par notre équipe (en général sous 24 h ouvrées) avant les premiers e-mails."
      : "C'est parti : votre campagne a démarré. Suivez-la jour après jour ci-dessous.",
  };
}

/** Régler une campagne en attente : ouvre la page de paiement (montant relu en base). */
export async function payBoost(id: string): Promise<ActionResult> {
  const session = await requireCompany("/dashboard/visibilite");
  if (session.activeCompany.role !== "COMPANY_ADMIN") return { ok: false, error: "Seul un administrateur de l'entreprise peut régler une campagne." };
  if (!z.uuid().safeParse(id).success) return { ok: false, error: "Campagne introuvable." };
  if (!boostPaymentOpen(session.isStaff)) return { ok: false, error: "Le paiement en ligne n'est pas encore ouvert." };
  if (!(await rateLimit("billing-checkout", 10, 3600))) return { ok: false, error: "Trop de tentatives. Réessayez dans quelques minutes." };
  const pay = await boostCheckout(id, payerOf(session));
  if ("url" in pay) redirect(pay.url);
  if ("error" in pay) return { ok: false, error: pay.error };
  revalidatePath("/dashboard/visibilite");
  return { ok: true, message: "Votre campagne a démarré." };
}

export async function cancelBoost(id: string): Promise<ActionResult> {
  await requireCompany("/dashboard/visibilite");
  const { error } = await (await createClient()).rpc("cancel_visibility_boost", { p_id: id });
  if (error) return { ok: false, error: error.code === "P0001" ? error.message : "Annulation impossible pour le moment." };
  await closeBoostCheckout(id);
  revalidatePath("/dashboard/visibilite");
  return { ok: true, message: "Demande annulée." };
}

/** Validation ou refus par l'équipe. */
export async function reviewBoost(id: string, approve: boolean, note?: string): Promise<ActionResult> {
  await requireStaff();
  const { error } = await (await createClient()).rpc("review_visibility_boost", { p_id: id, p_approve: approve, p_note: note?.trim() || null });
  if (error) return { ok: false, error: error.code === "P0001" || error.code === "42501" ? error.message : "Action impossible pour le moment." };
  revalidatePath("/admin/visibilite");
  return { ok: true, message: approve ? "Offre démarrée." : "Demande refusée." };
}

/** Arrêt d'une offre en cours par l'équipe (en cas de souci). */
export async function stopBoost(id: string, note?: string): Promise<ActionResult> {
  await requireStaff();
  const { error } = await (await createClient()).rpc("stop_visibility_boost", { p_id: id, p_note: note?.trim() || null });
  if (error) return { ok: false, error: error.code === "P0001" || error.code === "42501" ? error.message : "Action impossible pour le moment." };
  revalidatePath("/admin/visibilite");
  return { ok: true, message: "Offre arrêtée." };
}

/** Relecture de l'annonce d'une campagne par l'équipe : validée (les e-mails partent) ou à corriger. */
export async function reviewBoostAd(id: string, approve: boolean, note?: string): Promise<ActionResult> {
  const session = await requireStaff();
  if (!z.uuid().safeParse(id).success) return { ok: false, error: "Campagne introuvable." };
  const reason = (note ?? "").trim().slice(0, 500);
  if (!approve && reason.length < 5) return { ok: false, error: "Indiquez ce qu'il faut corriger (le message est transmis à l'entreprise)." };
  const db = createAdminClient();
  const { data: b } = await db.from("visibility_boosts").select("id, company_id, ad_title").eq("id", id).maybeSingle();
  if (!b?.ad_title) return { ok: false, error: "Campagne introuvable." };
  const { error } = await db
    .from("visibility_boosts")
    .update({ ad_status: approve ? "APPROVED" : "REJECTED", ad_review_note: approve ? null : reason, ad_reviewed_at: new Date().toISOString(), reviewed_by: session.userId })
    .eq("id", id);
  if (error) return { ok: false, error: "Action impossible pour le moment." };
  await db.from("audit_logs").insert({ action: approve ? "visibility.ad_approved" : "visibility.ad_rejected", entity_type: "visibility_boost", entity_id: id, actor_user_id: session.userId, metadata: { note: reason || null } });
  const { data: members } = await db.from("company_members").select("user_id").eq("company_id", b.company_id);
  if (members?.length)
    await db.from("notifications").insert(
      members.map((m) => ({
        user_id: m.user_id,
        type: approve ? "visibility_ad_approved" : "visibility_ad_rejected",
        title: approve ? "Votre annonce est validée : la campagne envoie ses présentations" : "Votre annonce est à corriger",
        body: approve ? b.ad_title : `${b.ad_title} : ${reason}`.slice(0, 500),
        link: "/dashboard/visibilite",
      })),
    );
  revalidatePath("/admin/visibilite");
  revalidatePath("/dashboard/visibilite");
  return { ok: true, message: approve ? "Annonce validée." : "Annonce renvoyée pour correction." };
}

/** Correction de l'annonce par l'entreprise (après « à corriger », ou avant la relecture) : renvoyée en relecture. */
export async function updateBoostAd(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const session = await requireCompany("/dashboard/visibilite");
  if (session.activeCompany.role !== "COMPANY_ADMIN") return { ok: false, error: "Seul un administrateur de l'entreprise peut modifier l'annonce." };
  const id = String(fd.get("id") ?? "");
  if (!z.uuid().safeParse(id).success) return { ok: false, error: "Campagne introuvable." };
  const clean = (v: FormDataEntryValue | null, max: number) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
  const ad = {
    title: clean(fd.get("ad_title"), AD_LIMITS.title),
    points: fd.getAll("ad_point").map((v) => clean(v, AD_LIMITS.point)).filter(Boolean).slice(0, 3),
    text: clean(fd.get("ad_text"), AD_LIMITS.text),
  };
  if (ad.title.length < 5) return { ok: false, error: "Donnez un titre à votre annonce (5 caractères au moins)." };
  const issues = adIssues(ad);
  if (issues.length) return { ok: false, error: issues[0] };
  const { data, error } = await createAdminClient()
    .from("visibility_boosts")
    .update({ ad_title: ad.title, ad_points: ad.points, ad_text: ad.text || null, ad_status: "PENDING_REVIEW", ad_review_note: null })
    .eq("id", id)
    .eq("company_id", session.activeCompany.company.id)
    .in("status", ["PENDING", "ACTIVE"])
    .select("id");
  if (error || !data?.length) return { ok: false, error: "Modification impossible pour cette campagne." };
  // Suivi de la campagne dans l'administration : correction par l'entreprise
  await createAdminClient().from("audit_logs").insert({ action: "visibility.ad_updated", entity_type: "visibility_boost", entity_id: id, actor_user_id: session.userId });
  revalidatePath("/dashboard/visibilite");
  revalidatePath("/admin/visibilite");
  return { ok: true, message: "Annonce renvoyée en relecture." };
}

/** « Améliorer mon texte » : version plus claire de l'annonce, sans rien inventer (l'entreprise garde la main). */
export async function improveCampaignAd(input: { title: string; points: string[]; text: string; objective: string }): Promise<ActionResult<{ title: string; points: string[]; text: string }>> {
  const session = await requireCompany("/dashboard/visibilite");
  if (!(await rateLimit("campaign-ad-improve", 8, 3600))) return { ok: false, error: "Vous avez beaucoup utilisé l'aide à la rédaction : réessayez dans une heure." };
  const ad = {
    title: String(input.title ?? "").slice(0, AD_LIMITS.title),
    points: (input.points ?? []).map((x) => String(x).slice(0, AD_LIMITS.point)).filter(Boolean).slice(0, 3),
    text: String(input.text ?? "").slice(0, AD_LIMITS.text),
  };
  if ((ad.title + ad.text).trim().length < 15) return { ok: false, error: "Écrivez d'abord quelques mots sur votre activité." };
  try {
    const { improveAd } = await import("@/lib/campaign-ad-writer");
    const co = session.activeCompany.company;
    const out = await improveAd(ad, { company: co.name, city: null, objective: OBJECTIVES.find((o) => o.value === input.objective)?.label ?? "Trouver des clients" });
    if (!out) return { ok: false, error: "L'aide à la rédaction n'a pas pu proposer de version : votre texte reste tel quel." };
    return { ok: true, data: out };
  } catch (e) {
    logServerError("campaign ad improve", e);
    return { ok: false, error: "L'aide à la rédaction est indisponible pour le moment." };
  }
}

/**
 * « Modifier mon e-mail » : l'entreprise change elle-même le texte de ses présentations.
 * Les prochains envois partent avec le nouveau texte (les e-mails déjà envoyés ne changent pas).
 * Mêmes contrôles qu'à la création : pas de lien, pas de coordonnées, pas de majuscules.
 */
export async function updateCampaignEmail(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const session = await requireCompany("/dashboard/visibilite");
  if (session.activeCompany.role !== "COMPANY_ADMIN") return { ok: false, error: "Seul un administrateur de l'entreprise peut modifier l'e-mail." };
  if (!(await rateLimit("campaign-email-edit", 20, 3600))) return { ok: false, error: "Trop de modifications. Réessayez dans une heure." };
  const id = String(fd.get("id") ?? "");
  if (!z.uuid().safeParse(id).success) return { ok: false, error: "Campagne introuvable." };
  const clean = (v: FormDataEntryValue | null, max: number) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
  const ad = {
    title: clean(fd.get("ad_title"), AD_LIMITS.title),
    points: fd.getAll("ad_point").map((v) => clean(v, AD_LIMITS.point)).filter(Boolean).slice(0, 3),
    text: clean(fd.get("ad_text"), AD_LIMITS.text),
  };
  const signer = clean(fd.get("ad_signer"), 60);
  const proof = clean(fd.get("ad_proof"), 140).replace(/\.$/, "");
  const offer = clean(fd.get("ad_offer"), 100).replace(/\.$/, "");
  if (ad.title.length < 5) return { ok: false, error: "Écrivez en une phrase ce que vous proposez (5 caractères au moins)." };
  const issues = adIssues({ ...ad, points: [...ad.points, ...(proof ? [proof] : []), ...(offer ? [offer] : []), ...(signer ? [signer] : [])] });
  if (issues.length) return { ok: false, error: issues[0] };
  const db = createAdminClient();
  const companyId = session.activeCompany.company.id;
  const { data: updated, error } = await db
    .from("visibility_boosts")
    .update({ ad_title: ad.title, ad_points: ad.points, ad_text: ad.text || null, ad_signer: signer || null, ad_proof: proof || null, ad_offer: offer || null, ad_status: "PENDING_REVIEW", ad_review_note: null })
    .eq("id", id)
    .eq("company_id", companyId)
    .in("status", ["PENDING", "ACTIVE"])
    .select("id, requested_by");
  if (error || !updated?.length) return { ok: false, error: "Modification impossible : cette campagne est terminée." };
  // Texte utilisé par les prochains envois
  const { data: oc } = await db.from("outreach_campaigns").select("id, intro_template").eq("kind", "BOOST").eq("boost_id", id).maybeSingle();
  if (oc?.intro_template) {
    let p: Record<string, unknown> = {};
    try {
      p = JSON.parse(oc.intro_template) as Record<string, unknown>;
    } catch {
      p = {};
    }
    const { senderPerson } = await import("@/lib/outreach/sender-person");
    const next = {
      ...p,
      headline: ad.title,
      points: ad.points,
      ...(ad.text ? { description: ad.text } : {}),
      proof: proof || null,
      freebie: offer || null,
      person: senderPerson(signer, session.activeCompany.company.name) ?? (p.person as string | null | undefined) ?? null,
    };
    await db.from("outreach_campaigns").update({ intro_template: JSON.stringify(next), updated_at: new Date().toISOString() }).eq("id", oc.id);
  }
  await db.from("audit_logs").insert({ action: "visibility.email_updated", entity_type: "visibility_boost", entity_id: id, actor_user_id: session.userId });
  revalidatePath(`/dashboard/visibilite/${id}`);
  revalidatePath("/dashboard/visibilite");
  revalidatePath("/admin/visibilite");
  return { ok: true, message: "C'est enregistré : les prochains e-mails partent avec votre nouveau texte." };
}
