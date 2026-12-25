import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { mainSector } from "@/lib/sector-families";
import { buyerAdvice } from "@/lib/campaign-advice";
import { logServerError } from "@/lib/errors";
import { GIFTS, giftState, type Occasion } from "@/lib/gifts-dates";

type Db = SupabaseClient<Database>;

/**
 * Le cadeau : la prochaine campagne à moitié prix. Rien n'est offert après le lancement payant (15 janvier) :
 * la campagne en cours, ou lancée avec le cadeau, s'arrête la veille au soir (request_visibility_boost).
 */
export const GIFT_DISCOUNT = { percent: 50, from: "2027-01-15", until: "2027-02-15" } as const;
const NEW_CAMPAIGN = { daily: 20, featured: 7, duration: 30 } as const;

export type GiftView = {
  claimed: boolean;
  /** NEW : pas encore de campagne, elle est lancée avec le cadeau. KEEP : une campagne est déjà en cours. */
  mode: "NEW" | "KEEP";
  who: string | null;
  region: string | null;
  /** Information sans laquelle la campagne ne saurait pas à qui, ou où, écrire. */
  missing: "métier" | "ville" | null;
};

/** Ce que l'entreprise va recevoir, avant ou après l'avoir ouvert. */
export async function christmasGift(admin: Db, companyId: string): Promise<GiftView> {
  const [{ data: gift }, { data: live }, { data: profile }, { data: company }] = await Promise.all([
    admin.from("gifts").select("detail").eq("company_id", companyId).eq("occasion", "noel-2026").maybeSingle(),
    admin.from("visibility_boosts").select("id").eq("company_id", companyId).eq("target", "COMPANY").eq("status", "ACTIVE").gt("daily_presentations", 0),
    admin.from("company_profiles").select("sectors").eq("company_id", companyId).maybeSingle(),
    admin.from("companies").select("region, postal_code").eq("id", companyId).maybeSingle(),
  ]);
  const detail = (gift?.detail ?? {}) as { mode?: "NEW" | "KEEP" };
  const sector = mainSector(profile?.sectors);
  const mode = detail.mode ?? (live?.length ? "KEEP" : "NEW");
  return { claimed: Boolean(gift), mode, who: buyerAdvice(sector)?.who ?? null, region: company?.region ?? null, missing: mode === "KEEP" ? null : !sector ? "métier" : !company?.region && !company?.postal_code ? "ville" : null };
}

/**
 * Active le cadeau de Noël, une seule fois par entreprise. `asUser` : client de la personne connectée (la base
 * vérifie qu'elle administre l'entreprise). En cas d'échec, le cadeau reste disponible. `first` : vrai au seul clic
 * qui l'active (l'équipe n'est prévenue qu'une fois).
 */
export async function claimChristmasGift(admin: Db, asUser: Db, p: { companyId: string; userId: string; now?: Date }): Promise<{ ok: true; mode: "NEW" | "KEEP"; first: boolean } | { ok: false; error: string }> {
  const now = p.now ?? new Date();
  if (giftState("noel", now) !== "OPEN") return { ok: false, error: "Ce cadeau n'est pas disponible pour le moment." };
  const view = await christmasGift(admin, p.companyId);
  if (view.claimed) return { ok: true, mode: view.mode, first: false };
  if (view.missing) return { ok: false, error: `Indiquez d'abord votre ${view.missing} dans la fiche de votre entreprise : nous saurons ainsi quelles entreprises contacter.` };
  const { error: taken } = await admin.from("gifts").insert({ company_id: p.companyId, occasion: "noel-2026", claimed_by: p.userId, detail: { mode: view.mode, ...GIFT_DISCOUNT } });
  // Deux clics en même temps : le premier a déjà tout fait
  if (taken?.code === "23505") return { ok: true, mode: view.mode, first: false };
  if (taken) {
    logServerError("gift claim", taken);
    return { ok: false, error: "Votre cadeau n'a pas pu être activé. Réessayez dans un instant." };
  }
  try {
    if (view.mode === "NEW") {
      const { data: id, error } = await asUser.rpc("request_visibility_boost", {
        p_company_id: p.companyId,
        p_target: "COMPANY",
        p_opportunity_id: null,
        p_daily: NEW_CAMPAIGN.daily,
        p_featured_days: NEW_CAMPAIGN.featured,
        p_duration_days: NEW_CAMPAIGN.duration,
        p_price_ht: 0,
      });
      if (error || !id) throw error ?? new Error("campagne non créée");
    } else {
      // La réduction ne crée rien d'autre : vérifier ici que la personne administre bien l'entreprise
      const { data: allowed } = await asUser.rpc("is_company_admin", { p_company_id: p.companyId });
      if (!allowed) throw new Error("Action non autorisée");
    }
    await admin.from("audit_logs").insert({ actor_user_id: p.userId, action: "gift.claimed", entity_type: "company", entity_id: p.companyId, metadata: { occasion: "noel-2026", mode: view.mode, ...GIFT_DISCOUNT } });
    return { ok: true, mode: view.mode, first: true };
  } catch (e) {
    logServerError("gift claim", e);
    await admin.from("gifts").delete().eq("company_id", p.companyId).eq("occasion", "noel-2026");
    return { ok: false, error: "Votre cadeau n'a pas pu être activé. Réessayez dans un instant." };
  }
}

/** Le cadeau attend encore cette entreprise (rappel sur le tableau de bord, jamais une fenêtre). */
export async function giftWaiting(admin: Db, occasion: Occasion, companyId: string, now = new Date()): Promise<boolean> {
  if (giftState(occasion, now) !== "OPEN") return false;
  const { data } = await admin.from("gifts").select("occasion").eq("company_id", companyId).eq("occasion", GIFTS[occasion].key).maybeSingle();
  return !data;
}
