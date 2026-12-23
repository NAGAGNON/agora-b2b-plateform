import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { mainSector } from "@/lib/sector-families";
import { buyerAdvice } from "@/lib/campaign-advice";
import { logServerError } from "@/lib/errors";
import { GIFTS, giftState, type Occasion } from "@/lib/gifts-dates";

type Db = SupabaseClient<Database>;

/** Un mois de plus : la campagne en cours continue, offerte, jusqu'au 28 février au soir (heure de Paris). */
export const EXTENDED_UNTIL = "2027-02-28T22:59:00.000Z";
/** Une campagne lancée avec le cadeau dure au moins jusqu'à la fin de la période offerte à tous. */
const FREE_UNTIL = "2027-01-31T22:59:00.000Z";
const NEW_CAMPAIGN = { daily: 20, featured: 7, duration: 30 } as const;

export type GiftView = {
  claimed: boolean;
  /** NEW : première campagne offerte. EXTEND : un mois de plus pour la campagne en cours. */
  mode: "NEW" | "EXTEND";
  until: string;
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
  const detail = (gift?.detail ?? {}) as { mode?: "NEW" | "EXTEND"; until?: string };
  const sector = mainSector(profile?.sectors);
  const mode = detail.mode ?? (live?.length ? "EXTEND" : "NEW");
  return { claimed: Boolean(gift), mode, until: detail.until ?? (mode === "EXTEND" ? EXTENDED_UNTIL : newEnd(new Date())), who: buyerAdvice(sector)?.who ?? null, region: company?.region ?? null, missing: mode === "EXTEND" ? null : !sector ? "métier" : !company?.region && !company?.postal_code ? "ville" : null };
}

const newEnd = (now: Date) => {
  const month = new Date(now.getTime() + NEW_CAMPAIGN.duration * 86_400_000).toISOString();
  return month > FREE_UNTIL ? month : FREE_UNTIL;
};

/**
 * Active le cadeau de Noël, une seule fois par entreprise. `asUser` : client de la personne connectée (la base
 * vérifie qu'elle administre l'entreprise). En cas d'échec, le cadeau reste disponible.
 */
export async function claimChristmasGift(admin: Db, asUser: Db, p: { companyId: string; userId: string; now?: Date }): Promise<{ ok: true; mode: "NEW" | "EXTEND"; until: string } | { ok: false; error: string }> {
  const now = p.now ?? new Date();
  if (giftState("noel", now) !== "OPEN") return { ok: false, error: "Ce cadeau n'est pas disponible pour le moment." };
  const view = await christmasGift(admin, p.companyId);
  if (view.claimed) return { ok: true, mode: view.mode, until: view.until };
  if (view.missing) return { ok: false, error: `Indiquez d'abord votre ${view.missing} dans la fiche de votre entreprise : nous saurons ainsi quelles entreprises contacter.` };
  const { error: taken } = await admin.from("gifts").insert({ company_id: p.companyId, occasion: "noel-2026", claimed_by: p.userId, detail: { mode: view.mode, until: view.until } });
  // Deux clics en même temps : le premier a déjà tout fait
  if (taken?.code === "23505") return { ok: true, mode: view.mode, until: view.until };
  if (taken) {
    logServerError("gift claim", taken);
    return { ok: false, error: "Votre cadeau n'a pas pu être activé. Réessayez dans un instant." };
  }
  try {
    if (view.mode === "EXTEND") {
      const { error } = await admin
        .from("visibility_boosts")
        .update({ ends_at: view.until })
        .eq("company_id", p.companyId)
        .eq("target", "COMPANY")
        .eq("status", "ACTIVE")
        .lt("ends_at", view.until);
      if (error) throw error;
    } else {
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
      const { error: e2 } = await admin.from("visibility_boosts").update({ ends_at: view.until, note: "Cadeau de Noël 2026" }).eq("id", id);
      if (e2) throw e2;
    }
    await admin.from("audit_logs").insert({ actor_user_id: p.userId, action: "gift.claimed", entity_type: "company", entity_id: p.companyId, metadata: { occasion: "noel-2026", mode: view.mode, until: view.until } });
    return { ok: true, mode: view.mode, until: view.until };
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
