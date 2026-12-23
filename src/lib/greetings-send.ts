import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { christmasGreeting, newYearGreeting, type OpenMarkets } from "@/lib/email/greeting-template";
import { safeFirstName } from "@/lib/first-name";
import { GREETINGS, greetingToday } from "@/lib/gifts-dates";
import { mainSector } from "@/lib/sector-families";

/** Nom de l'entreprise dans une phrase, sinon null (« votre entreprise ») : ni « auto entrepreneur », ni « En création ». */
export function nameForText(raw: string): string | null {
  const n = raw.replace(/\s+/g, " ").trim();
  return n.length < 3 || n.length > 34 || /^(auto|micro)[- ]?entrepr|cr[ée]ation$|^partenaire\b|^particulier\b/i.test(n) ? null : n;
}

/** Au-dessous, le chiffre du métier ne donne pas envie : on montre celui de toute la France. */
const MIN_IN_TRADE = 20;

/** Marchés publics ouverts, comptés une fois par métier. */
function openMarkets(db: ReturnType<typeof createAdminClient>, now: Date) {
  const cache = new Map<string, Promise<number>>();
  const count = (slug: string | null) => {
    const known = cache.get(slug ?? "");
    if (known) return known;
    const query = db.from("opportunities").select("id", { count: "exact", head: true }).eq("status", "PUBLISHED").eq("type", "PUBLIC_TENDER").gt("response_deadline", now.toISOString());
    const result = (async () => {
      const { count: n, error } = await (slug ? query.eq("sector_slug", slug) : query);
      if (error) throw error;
      return n ?? 0;
    })();
    cache.set(slug ?? "", result);
    return result;
  };
  const labels = (async () => new Map(((await db.from("sectors").select("slug, label")).data ?? []).map((s) => [s.slug, s.label])))();
  return async (sectors: readonly string[] | null | undefined): Promise<OpenMarkets> => {
    const slug = mainSector(sectors);
    const label = slug ? (await labels).get(slug) : undefined;
    const inTrade = slug && label ? await count(slug) : 0;
    return slug && label && inTrade >= MIN_IN_TRADE ? { count: inTrade, trade: { slug, label } } : { count: await count(null), trade: null };
  };
}

/**
 * Vœux de Noël (25/12) et du nouvel an (01/01) : un e-mail par inscrit, le jour même, une seule fois.
 * Tous les comptes actifs, anciens et nouveaux ; une personne qui a coupé nos e-mails n'en reçoit pas.
 */
export async function queueGreetings(now = new Date()): Promise<{ occasion: string | null; queued: number }> {
  const occasion = greetingToday(now);
  if (!occasion) return { occasion: null, queued: 0 };
  const db = createAdminClient();
  const key = GREETINGS[occasion].key;
  const [{ data: users, error }, { data: rows }] = await Promise.all([
    db
      .from("users")
      .select("id, email, full_name, company_members(created_at, company:companies(id, name, company_profiles(sectors)))")
      .eq("status", "ACTIVE")
      .eq("is_internal", false)
      .eq("is_demo", false)
      .eq("notify_email", true)
      .limit(5000),
    db.from("greetings").select("user_id, first_name, sent_at").eq("occasion", key).limit(5000),
  ]);
  if (error) throw error;
  const known = new Map((rows ?? []).map((r) => [r.user_id, r]));
  const { data: live } = await db.from("visibility_boosts").select("company_id").eq("target", "COMPANY").eq("status", "ACTIVE").gt("daily_presentations", 0);
  const inCampaign = new Set((live ?? []).map((b) => b.company_id));
  const markets = openMarkets(db, now);
  let queued = 0;
  for (const u of users ?? []) {
    const row = known.get(u.id);
    if (row?.sent_at || !u.email) continue;
    // Réservation avant la mise en file : deux passages en même temps n'envoient qu'un e-mail
    const { data: mine } = row
      ? await db.from("greetings").update({ sent_at: now.toISOString() }).eq("user_id", u.id).eq("occasion", key).is("sent_at", null).select("user_id")
      : await db.from("greetings").upsert({ user_id: u.id, occasion: key, first_name: safeFirstName(u.full_name), sent_at: now.toISOString() }, { onConflict: "user_id,occasion", ignoreDuplicates: true }).select("user_id");
    if (!mine?.length) continue;
    const member = [...(u.company_members ?? [])].sort((a, b) => a.created_at.localeCompare(b.created_at))[0];
    const company = member ? (Array.isArray(member.company) ? member.company[0] : member.company) : null;
    const person = {
      firstName: row ? row.first_name : safeFirstName(u.full_name),
      company: company ? nameForText(company.name) : null,
      hasCampaign: Boolean(company && inCampaign.has(company.id)),
    };
    const profile = company ? (Array.isArray(company.company_profiles) ? company.company_profiles[0] : company.company_profiles) : null;
    const greeting = occasion === "noel" ? christmasGreeting(person) : newYearGreeting(person, await markets(profile?.sectors));
    const { error: e } = await db.from("email_outbox").insert({ user_id: u.id, to_email: u.email, template: "greeting", subject: greeting.subject, payload: JSON.parse(JSON.stringify({ greeting })) });
    if (e) throw e;
    queued++;
  }
  return { occasion, queued };
}
