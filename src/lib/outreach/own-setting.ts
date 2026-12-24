import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";

/** Réglage de la prospection de LinkProB2B pour elle-même (platform_settings). Absent : rien ne part. */
export const OWN_KEY = "outreach.own";
export type OwnSetting = { enabled?: boolean; starts_on?: string; daily?: number; steps?: { from: string; daily: number }[]; paused_reason?: string; paused_at?: string };
/** Rythme le plus élevé prévu : au-delà, le risque pour l'adresse d'envoi (partagée avec les campagnes des clients) est trop grand. */
const OWN_MAX = 300;
const parisDay = (d = new Date()) => d.toLocaleDateString("sv-SE", { timeZone: "Europe/Paris" });

export async function ownSetting(db: SupabaseClient<Database>): Promise<OwnSetting> {
  const { data } = await db.from("platform_settings").select("value").eq("key", OWN_KEY).maybeSingle();
  return (data?.value ?? {}) as OwnSetting;
}
/** Nombre de nouvelles entreprises autorisé aujourd'hui (0 : coupée, en pause ou pas encore commencée). */
export function ownDaily(s: OwnSetting, today = parisDay()): number {
  if (!s.enabled || !s.starts_on || today < s.starts_on) return 0;
  return Math.max(0, Math.min(OWN_MAX, Math.floor(s.daily ?? 0)));
}
/** Trop de rebonds ou de plaintes : aucune nouvelle entreprise tant que ça ne redescend pas (les réponses partent toujours). */
export const ownHold = (h: { bounce: number; complaint: number } | null) => !!h && (h.bounce > 0.02 || h.complaint > 0.001);
/**
 * Étape suivante de la montée (null : on garde le rythme actuel). Une étape à la fois, à partir de sa date, et seulement
 * si les 7 derniers jours sont très bons : au plus 1 % de rebonds, moins de 0,05 % de plaintes pour spam, et 0,5 % de
 * désinscriptions au plus sur au moins 100 entreprises. Chiffres indisponibles : le rythme ne bouge pas.
 */
export function ownNextDaily(s: OwnSetting, stats: { contactees: number; desinscrits: number }, h: { bounce: number; complaint: number } | null, today = parisDay()): number | null {
  const next = [...(s.steps ?? [])].sort((a, b) => a.daily - b.daily).find((x) => x.daily > (s.daily ?? 0));
  if (!s.enabled || !next || today < next.from || !h) return null;
  const good = h.bounce <= 0.01 && h.complaint < 0.0005 && stats.contactees >= 100 && stats.desinscrits / stats.contactees <= 0.005;
  return good ? Math.min(OWN_MAX, next.daily) : null;
}
