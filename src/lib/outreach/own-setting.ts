import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";

/** Réglage de la prospection de LinkProB2B pour elle-même (platform_settings). Absent : rien ne part. */
export const OWN_KEY = "outreach.own";
export type OwnSetting = { enabled?: boolean; starts_on?: string; daily?: number; paused_reason?: string; paused_at?: string };
const parisDay = (d = new Date()) => d.toLocaleDateString("sv-SE", { timeZone: "Europe/Paris" });

export async function ownSetting(db: SupabaseClient<Database>): Promise<OwnSetting> {
  const { data } = await db.from("platform_settings").select("value").eq("key", OWN_KEY).maybeSingle();
  return (data?.value ?? {}) as OwnSetting;
}
/** Nombre de nouvelles entreprises autorisé aujourd'hui (0 : coupée, en pause ou pas encore commencée). */
export function ownDaily(s: OwnSetting, today = parisDay()): number {
  if (!s.enabled || !s.starts_on || today < s.starts_on) return 0;
  return Math.max(0, Math.min(50, Math.floor(s.daily ?? 0)));
}
