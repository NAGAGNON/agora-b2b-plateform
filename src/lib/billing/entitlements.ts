import "server-only";
import { cache } from "react";
import { createClient } from "@/lib/supabase/server";
import type { PlanCode } from "@/lib/billing/plans";

/** Offre effective d'une entreprise (lue en base ; les limites y sont appliquées). */
export const companyPlan = cache(async (companyId: string): Promise<PlanCode> => {
  const supabase = await createClient();
  const { data } = await supabase.rpc("company_plan", { p_company_id: companyId });
  return (data === "PRO" || data === "BUSINESS" ? data : "FREE") as PlanCode;
});

export const isPaid = (plan: PlanCode) => plan !== "FREE";

/**
 * Phase de lancement : toutes les fonctionnalités sont gratuites (interrupteur « billing.free_launch »,
 * activé par défaut). Les limites de l'offre Gratuite ne s'appliquent qu'une fois la phase terminée.
 */
export const freeLaunch = cache(async (): Promise<boolean> => {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("free_launch");
  return error ? true : data !== false;
});

/**
 * Fin des campagnes offertes : la veille du lancement payant (réglage « billing.launch_date »). Nombre de jours
 * restants et date écrite, ou null hors de la phase gratuite.
 */
export async function freeCampaignWindow(): Promise<{ days: number; until: string } | null> {
  if (!(await freeLaunch())) return null;
  const supabase = await createClient();
  const { data } = await supabase.rpc("free_until");
  const ms = data ? new Date(data).getTime() - Date.now() : 0;
  if (!data || ms <= 0) return null;
  return { days: Math.max(1, Math.ceil(ms / 86_400_000)), until: new Intl.DateTimeFormat("fr-FR", { timeZone: "Europe/Paris", day: "numeric", month: "long", year: "numeric" }).format(new Date(data)) };
}

/** Accès complet aux fonctionnalités : offre payante, ou phase de lancement gratuite. */
export async function hasFullAccess(companyId: string): Promise<boolean> {
  const [plan, launch] = await Promise.all([companyPlan(companyId), freeLaunch()]);
  return launch || isPaid(plan);
}
