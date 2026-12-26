import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { comebackEmail, type ComebackPerson } from "@/lib/email/comeback-template";
import { safeFirstName } from "@/lib/first-name";
import { regionByName } from "@/lib/geo";
import { recipientToken } from "@/lib/outreach/token";
import { mainSector } from "@/lib/sector-families";

/**
 * Message aux inscrits qu'on n'a pas revus, validé par le fondateur le 26/12/2026 : un seul envoi, le jeudi
 * 7 janvier 2027 à 9 h 40. Personnes absentes depuis le 26 novembre et toujours absentes ce jour-là ; celles
 * revenues entre-temps, désinscrites ou en erreur d'adresse n'en reçoivent pas, ni un client qui a un retour
 * de campagne à traiter (un appel vaut mieux).
 */
export const COMEBACK = { key: "retour-2027-01", from: "2027-01-07T08:30:00Z", until: "2027-01-07T17:00:00Z", notSeenSince: "2026-11-26T11:30:00Z" } as const;

type Db = ReturnType<typeof createAdminClient>;
const one = <T,>(v: T | T[] | null | undefined): T | null => (Array.isArray(v) ? (v[0] ?? null) : (v ?? null));

/** Métier le plus regardé par une personne sans fiche, et la date de sa dernière consultation dans ce métier. */
async function viewedTrade(db: Db, userId: string): Promise<{ sector: string; at: Date } | null> {
  const { data: views } = await db.from("analytics_events").select("created_at, properties").eq("user_id", userId).eq("event_name", "view_opportunity").order("created_at", { ascending: false }).limit(200);
  const seen = (views ?? []).flatMap((v) => {
    const id = (v.properties as { opportunity_id?: unknown } | null)?.opportunity_id;
    return typeof id === "string" && /^[0-9a-f-]{36}$/i.test(id) ? [{ id, at: v.created_at }] : [];
  });
  if (!seen.length) return null;
  const { data: offers } = await db.from("opportunities").select("id, sector_slug").in("id", [...new Set(seen.map((s) => s.id))]);
  const sectorOf = new Map((offers ?? []).map((o) => [o.id, o.sector_slug]));
  const trades = new Map<string, { n: number; at: string }>();
  for (const s of seen) {
    const sector = sectorOf.get(s.id);
    if (sector) trades.set(sector, { n: (trades.get(sector)?.n ?? 0) + 1, at: trades.get(sector)?.at ?? s.at });
  }
  const best = [...trades].sort((a, b) => b[1].n - a[1].n)[0];
  return best ? { sector: best[0], at: new Date(best[1].at) } : null;
}

/** Marchés auxquels on peut répondre aujourd'hui dans un métier et une région (sans les projets à venir, que la page affiche aussi). */
async function openIn(db: Db, sector: string, region: string): Promise<number> {
  const { data, error } = await db.rpc("search_opportunities", { p_sector: sector, p_region: region, p_status: "OPEN", p_types: ["PUBLIC_TENDER"], p_limit: 1, p_include_demo: false });
  if (error) throw error;
  return data?.[0]?.total_count ?? 0;
}

/** Contenu de l'e-mail pour une personne. */
async function personOf(db: Db, u: { id: string; full_name: string | null; created_at: string }, company: { sectors: string[] | null; region: string | null } | null): Promise<ComebackPerson> {
  const own = mainSector(company?.sectors);
  const viewed = own ? null : await viewedTrade(db, u.id);
  const sector = own ?? viewed?.sector ?? null;
  const region = regionByName(company?.region);
  return {
    firstName: safeFirstName(u.full_name),
    signedUp: new Date(u.created_at),
    viewedAt: viewed?.at ?? null,
    sector,
    region: region ? { name: region.name, slug: region.slug } : null,
    openInRegion: sector && region ? await openIn(db, sector, region.name) : 0,
    hasProfile: Boolean(own || (company && region)),
  };
}

export async function queueComeback(now = new Date()): Promise<{ due: boolean; queued: number }> {
  if (now < new Date(COMEBACK.from) || now >= new Date(COMEBACK.until)) return { due: false, queued: 0 };
  const db = createAdminClient();
  const { data: users, error } = await db
    .from("users")
    .select("id, email, full_name, created_at, last_seen_at, company_members(created_at, company:companies(id, region, company_profiles(sectors)))")
    .eq("status", "ACTIVE")
    .eq("platform_role", "USER")
    .eq("is_internal", false)
    .eq("is_demo", false)
    .eq("notify_email", true)
    .lt("created_at", COMEBACK.notSeenSince)
    .or(`last_seen_at.is.null,last_seen_at.lt.${COMEBACK.notSeenSince}`)
    .order("created_at")
    .limit(500);
  if (error) throw error;
  const emails = (users ?? []).map((u) => u.email.toLowerCase());
  const [{ data: done, error: e1 }, { data: veille, error: e2 }, { data: refused, error: e3 }, { data: returns, error: e4 }] = await Promise.all([
    db.from("greetings").select("user_id").eq("occasion", COMEBACK.key).limit(1000),
    db.from("veille_suppressions").select("email").in("email", emails),
    db.from("outreach_suppressions").select("value").eq("kind", "EMAIL").in("value", emails),
    db.from("company_contacts").select("company_id").is("handled_at", null).limit(1000),
  ]);
  // Une liste d'exclusion illisible : on n'envoie rien plutôt que d'écrire à une personne désinscrite
  const failed = e1 ?? e2 ?? e3 ?? e4;
  if (failed) throw failed;
  const skip = new Set([...(veille ?? []).map((v) => v.email), ...(refused ?? []).map((r) => r.value)]);
  const already = new Set((done ?? []).map((d) => d.user_id));
  const waiting = new Set((returns ?? []).map((r) => r.company_id));
  let queued = 0;
  for (const u of users ?? []) {
    if (already.has(u.id) || skip.has(u.email.toLowerCase())) continue;
    const companies = [...(u.company_members ?? [])].sort((a, b) => a.created_at.localeCompare(b.created_at)).flatMap((m) => one(m.company) ?? []);
    if (companies.some((c) => waiting.has(c.id))) continue;
    const c = companies[0];
    const email = comebackEmail(await personOf(db, u, c ? { sectors: one(c.company_profiles)?.sectors ?? null, region: c.region } : null));
    // Réservation avant la mise en file : deux passages en même temps n'envoient qu'un e-mail
    const { data: mine, error: e } = await db.from("greetings").upsert({ user_id: u.id, occasion: COMEBACK.key, first_name: null, sent_at: now.toISOString() }, { onConflict: "user_id,occasion", ignoreDuplicates: true }).select("user_id");
    if (e) throw e;
    if (!mine?.length) continue;
    const { error: failedInsert } = await db.from("email_outbox").insert({ user_id: u.id, to_email: u.email, template: "comeback", subject: email.subject, payload: JSON.parse(JSON.stringify({ comeback: email, stop: `/api/compte/desabonnement?jeton=${recipientToken(u.id)}` })) });
    if (failedInsert) {
      await db.from("greetings").delete().eq("user_id", u.id).eq("occasion", COMEBACK.key);
      throw failedInsert;
    }
    queued++;
  }
  return { due: true, queued };
}

/** « Ne plus recevoir nos e-mails » : notifications, actualités et veille coupées ; rien n'est supprimé du compte. */
export async function stopAllEmails(userId: string): Promise<boolean> {
  const db = createAdminClient();
  const { data: u, error } = await db.from("users").update({ notify_email: false, marketing_consent: false }).eq("id", userId).select("email").maybeSingle();
  if (error || !u) return false;
  const results = await Promise.all([
    db.from("veille_suppressions").upsert({ email: u.email.toLowerCase(), reason: "UNSUBSCRIBE" }, { onConflict: "email", ignoreDuplicates: true }),
    db.from("veille_preferences").upsert({ user_id: userId, frequency: "NONE", updated_at: new Date().toISOString() }, { onConflict: "user_id" }),
    db.from("veille_sends").update({ status: "SKIPPED", error: "Désinscription" }).eq("user_id", userId).eq("status", "PENDING"),
  ]);
  return results.every((r) => !r.error);
}
