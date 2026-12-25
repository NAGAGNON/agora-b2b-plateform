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

/**
 * Tarif de bienvenue (Pro à 19,99 € HT les 3 premiers mois) : inscrit après le lancement, découverte gratuite
 * terminée, entreprise jamais abonnée. Les anciens inscrits paient le prix normal.
 */
export async function welcomePrice(userId: string, companyId: string): Promise<boolean> {
  const d = await discoveryOf(userId);
  if (!d || d.former || !d.ended) return false;
  const { count, error } = await createAdminClient().from("subscriptions").select("id", { count: "exact", head: true }).eq("company_id", companyId);
  return !error && !count;
}
