import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { creditsEnabled } from "@/lib/billing/credits-switch";
import { logServerError } from "@/lib/errors";

/** Où en est la découverte gratuite d'un inscrit (fonction free_discovery). */
export type Discovery = { former: boolean; used: number; limit: number; days: number; max_days: number; ended: boolean; reason: "FORMER" | "VIEWS" | "DAYS" | null };

export async function discoveryOf(userId: string): Promise<Discovery | null> {
  if (!(await creditsEnabled())) return null;
  const db = createAdminClient() as unknown as { rpc: (f: string, a: object) => Promise<{ data: Discovery | null; error: unknown }> };
  const { data, error } = await db.rpc("free_discovery", { p_user_id: userId });
  if (error) logServerError("free discovery", error);
  return error ? null : data;
}

/** Entreprise créée après le lancement et jamais abonnée. En cas d'erreur de lecture : non. */
async function neverPaidNewCompany(companyId: string): Promise<boolean> {
  const db = createAdminClient();
  const [subs, company, launched] = await Promise.all([
    db.from("subscriptions").select("id", { count: "exact", head: true }).eq("company_id", companyId),
    db.from("companies").select("created_at").eq("id", companyId).maybeSingle(),
    db.from("platform_settings").select("value").eq("key", "billing.launched_at").maybeSingle(),
  ]);
  if (subs.error || subs.count || !company.data || launched.error) return false;
  const at = launched.data?.value ? new Date(String(launched.data.value)).getTime() : 0;
  return new Date(company.data.created_at).getTime() >= at;
}

/**
 * Essai de 7 jours avec carte : seulement pour qui n'a pas encore profité du gratuit. Refusé aux membres et aux
 * entreprises inscrits avant le lancement, une fois la découverte gratuite terminée, ou après un premier abonnement.
 */
export async function trialAllowed(userId: string, companyId: string | null): Promise<boolean> {
  if (!(await creditsEnabled())) return true; // avant le lancement : aperçu de l'équipe seulement
  const d = await discoveryOf(userId);
  if (!d || d.ended) return false;
  return !companyId || neverPaidNewCompany(companyId);
}

/**
 * Tarif de bienvenue (Pro à 19,99 € HT les 3 premiers mois) : découverte gratuite terminée, membre et entreprise
 * inscrits après le lancement, jamais abonnés. Les anciens inscrits paient le prix normal.
 */
export async function welcomePrice(userId: string, companyId: string | null): Promise<boolean> {
  const d = await discoveryOf(userId);
  if (!d || d.former || !d.ended) return false;
  return !companyId || neverPaidNewCompany(companyId);
}
