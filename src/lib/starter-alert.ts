import { mainSector } from "@/lib/sector-families";
import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { logServerError } from "@/lib/errors";
import { recipientFromReferral } from "@/lib/outreach/tracking";
import { siteUrl } from "@/lib/seo";
import { sendWelcome } from "@/lib/email/auth-emails";
import { notifyAdminsOfSignup } from "@/lib/signup-notify";
import { buyerAlertName, followBuyer } from "@/lib/buyer-follow";
import { alertTermsFor } from "@/lib/skill-catalog";
import { resolveDepartment } from "@/lib/company-department";

type Criteria = { sector: string | null; department: string | null; buyerName?: string | null; skills?: string[] };

const OFFER_PATH = /^\/opportunites\/([0-9a-f-]{36})(?:[/?#]|$)/i;
const BUYER_PATH = /^\/acheteurs\/([a-z0-9-]{1,80})(?:[/?#]|$)/;

/**
 * Ce que l'on sait de la personne au moment de l'inscription, sans rien inventer : l'offre qu'elle
 * voulait ouvrir (page de retour), sinon l'e-mail de prospection qui l'a amenée (offre proposée et
 * département de son entreprise).
 */
export async function signupCriteria(next: string | null | undefined, ref: FormDataEntryValue | string | null | undefined): Promise<Criteria | null> {
  const db = createAdminClient();
  const offerId = next ? OFFER_PATH.exec(next)?.[1] : undefined;
  if (offerId) {
    const { data: o } = await db.from("opportunities").select("sector_slug, department_code").eq("id", offerId).maybeSingle();
    if (o?.sector_slug) return { sector: o.sector_slug, department: o.department_code };
  }
  // Venu d'une page acheteur : métier et département de ses annonces les plus récentes
  const buyer = next ? BUYER_PATH.exec(next)?.[1] : undefined;
  if (buyer) {
    const { data: rows } = await db.rpc("buyer_opportunities", { p_slug: buyer, p_limit: 20 });
    const latest = (rows ?? []).filter((o) => o.sector_slug).sort((a, b) => Number(b.is_open) - Number(a.is_open) || (b.published_at ?? "").localeCompare(a.published_at ?? ""))[0];
    // Inscription depuis « Suivez cet acheteur » : l'alerte suit cet acheteur précisément
    if (latest || rows?.[0]) return { sector: latest?.sector_slug ?? null, department: latest?.department_code ?? null, buyerName: rows?.[0]?.buyer_name ?? null };
  }
  const r = typeof ref === "string" ? await recipientFromReferral(ref) : null;
  if (r) {
    const [{ data: link }, { data: p }] = await Promise.all([
      db.from("outreach_recipient_opportunities").select("opportunity:opportunities(sector_slug)").eq("recipient_id", r.id).limit(1).maybeSingle(),
      db.from("outreach_prospects").select("department_code, sectors").eq("id", r.prospect_id).maybeSingle(),
    ]);
    const opp = Array.isArray(link?.opportunity) ? link?.opportunity[0] : link?.opportunity;
    const sector = opp?.sector_slug ?? mainSector(p?.sectors);
    if (sector) return { sector, department: p?.department_code ?? null };
  }
  return null;
}

/**
 * Alerte de départ créée à l'inscription (secteur et département connus) : la personne reçoit les
 * nouvelles offres de son métier sans avoir à la configurer. Une seule, uniquement si elle n'en a
 * aucune ; modifiable ou arrêtable en un clic (Alertes, lien dans chaque e-mail). Jamais bloquant.
 */
export async function createStarterAlert(userId: string, criteria: Criteria | null): Promise<boolean> {
  if (!criteria?.sector) return false;
  try {
    const db = createAdminClient();
    // Compétences connues (profil express) : alerte précise sur les mots du métier ; toute la France
    // pour les métiers exercés à distance (traduction, graphisme…), sinon le département
    const { terms, remote } = alertTermsFor(criteria.skills ?? []);
    if (terms.length) {
      const department = remote ? null : criteria.department;
      const { data: d } = department ? await db.from("departments").select("name").eq("code", department).maybeSingle() : { data: null };
      const name = [(criteria.skills ?? []).slice(0, 3).join(", "), d?.name ?? (remote ? "toute la France" : null)].filter(Boolean).join(" — ").slice(0, 120);
      const row = { name, sector_slug: criteria.sector, department_code: department, region: null, match_terms: terms, frequency: "DAILY" as const };
      // Alerte large créée à l'inscription (secteur seul, sans mots) : remplacée par l'alerte précise
      const { data: existing } = await db.from("alerts").select("id, match_terms, skills, keywords").eq("user_id", userId);
      const broad = (existing ?? []).find((a) => !a.match_terms?.length && !a.skills?.length && !a.keywords?.trim());
      if (broad && (existing ?? []).length === 1) {
        const { error } = await db.from("alerts").update(row).eq("id", broad.id);
        if (error) throw error;
        return true;
      }
      if ((existing ?? []).length) return false;
      const { error } = await db.from("alerts").insert({ user_id: userId, ...row });
      if (error) throw error;
      return true;
    }
    const { count } = await db.from("alerts").select("id", { count: "exact", head: true }).eq("user_id", userId);
    if (count) return false;
    const [{ data: s }, { data: d }] = await Promise.all([
      db.from("sectors").select("label").eq("slug", criteria.sector).maybeSingle(),
      criteria.department ? db.from("departments").select("name").eq("code", criteria.department).maybeSingle() : Promise.resolve({ data: null }),
    ]);
    const name = [s?.label ?? "Mon secteur", d?.name].filter(Boolean).join(" — ").slice(0, 120);
    const { error } = await db.from("alerts").insert({ user_id: userId, name, sector_slug: criteria.sector, department_code: criteria.department, frequency: "DAILY" });
    if (error) throw error;
    return true;
  } catch (e) {
    logServerError("starter alert", e);
    return false;
  }
}

/** Offres ouvertes les plus récentes du secteur (et du département s'il y en a assez), pour l'e-mail de bienvenue. */
export async function welcomeOffers(criteria: Criteria | null, limit = 4): Promise<{ label: string; url: string }[]> {
  if (!criteria?.sector) return [];
  try {
    const db = createAdminClient();
    const base = () =>
      db
        .from("opportunities")
        .select("id, title")
        .eq("status", "PUBLISHED")
        .eq("visibility", "PUBLIC")
        .eq("is_demo", false)
        .eq("sector_slug", criteria.sector!)
        .or(`response_deadline.is.null,response_deadline.gt.${new Date().toISOString()}`)
        .order("published_at", { ascending: false })
        .limit(limit);
    let rows = criteria.department ? (await base().eq("department_code", criteria.department)).data ?? [] : [];
    if (rows.length < 2) rows = (await base()).data ?? [];
    return rows.map((o) => ({ label: o.title, url: `${siteUrl()}/opportunites/${o.id}` }));
  } catch (e) {
    logServerError("welcome offers", e);
    return [];
  }
}

/** Accueil d'un nouvel inscrit : alerte de départ (si possible) puis e-mail de bienvenue avec les offres de son domaine. */
export async function welcomeNewMember(user: { id: string; email: string }, next: string | null | undefined, ref?: FormDataEntryValue | string | null, visit?: FormDataEntryValue | string | null) {
  // Visite pendant laquelle le compte a été créé : provenance de l'inscrit (bilan, tableau de bord)
  if (typeof visit === "string" && /^[0-9a-f-]{36}$/i.test(visit)) {
    await createAdminClient().from("users").update({ signup_visit: visit }).eq("id", user.id).is("signup_visit", null).then(({ error }) => error && logServerError("signup visit", error));
  }
  const criteria = await signupCriteria(next, ref ?? null).catch(() => null);
  let alertName: string | null = null;
  // Venu d'une page acheteur : alerte qui suit cet acheteur (ses nouveaux appels d'offres)
  if (criteria?.buyerName && (await followBuyer(createAdminClient(), user.id, criteria.buyerName).catch(() => false))) {
    alertName = buyerAlertName(criteria.buyerName);
    await sendWelcome(user.email, user.id, { offers: await welcomeOffers(criteria), alertName });
    await notifyAdminsOfSignup(user.id, alertName);
    return;
  }
  const created = await createStarterAlert(user.id, criteria);
  if (created) {
    const { data } = await createAdminClient().from("alerts").select("name").eq("user_id", user.id).order("created_at").limit(1).maybeSingle();
    alertName = data?.name ?? null;
  }
  await sendWelcome(user.email, user.id, { offers: await welcomeOffers(criteria), alertName });
  // Notification aux administrateurs (adresse du rapport du soir) : qui vient de s'inscrire et d'où
  await notifyAdminsOfSignup(user.id, alertName);
}

/** Métiers où l'on vend couramment dans toute la France : une alerte nationale le reste (l'e-mail classe la région d'abord). */
const NATIONAL_SECTORS = new Set(["sous-traitance-industrielle", "fournitures-industrielles", "informatique", "cybersecurite", "conseil"]);
const NATIONAL_ZONE = /france|national|international|europe|partout/i;

/**
 * Alertes trop générales rendues précises dès que la fiche entreprise est remplie (création ou mise à jour) :
 * une alerte sans mots du métier reçoit ceux des compétences de la fiche, une alerte sans métier reçoit le
 * secteur précis de l'entreprise, une alerte sans zone reçoit le département de l'entreprise (sauf métiers
 * exercés à distance). Ne touche jamais une alerte que la personne a précisée elle-même (mots, compétences,
 * mots-clés, acheteurs suivis), sauf pour ajouter le département à une alerte créée par nous sans zone
 * (nom fait des seules compétences) : elle ramenait des offres de toute la France. Sans alerte : alerte de départ sur ce métier et ce département. Jamais bloquant.
 */
export async function sharpenAlerts(userId: string, company: { sectors: string[]; skills: string[]; department: string | null; zone?: string | null }) {
  try {
    const db = createAdminClient();
    const sector = mainSector(company.sectors);
    const { terms, remote } = alertTermsFor(company.skills);
    const { data: alerts } = await db.from("alerts").select("id, name, sector_slug, department_code, extra_departments, region, widen_region, place_slug, match_terms, skills, keywords, buyer_terms").eq("user_id", userId).eq("is_active", true);
    if (!alerts?.length) {
      if (sector) await createStarterAlert(userId, { sector, department: company.department, skills: company.skills });
      return;
    }
    const local = Boolean(company.department) && !remote && !NATIONAL_ZONE.test(company.zone ?? "");
    const autoName = company.skills.slice(0, 3).join(", ").slice(0, 120);
    for (const a of alerts) {
      const noZone = !a.department_code && !a.extra_departments?.length && !a.region && !a.widen_region && !a.place_slug;
      if (local && noZone && a.match_terms?.length && !a.skills?.length && !a.keywords?.trim() && !a.buyer_terms?.length && a.name === autoName && !NATIONAL_SECTORS.has(a.sector_slug ?? "")) {
        const { data: d } = await db.from("departments").select("name").eq("code", company.department!).maybeSingle();
        await db.from("alerts").update({ department_code: company.department!, name: [autoName, d?.name].filter(Boolean).join(" — ").slice(0, 120) }).eq("id", a.id);
        continue;
      }
      if (a.match_terms?.length || a.skills?.length || a.keywords?.trim() || a.buyer_terms?.length) continue;
      const patch: { match_terms?: string[]; sector_slug?: string; department_code?: string } = {};
      if (terms.length) patch.match_terms = terms;
      if (!a.sector_slug && sector) patch.sector_slug = sector;
      if (noZone && local && company.department) patch.department_code = company.department;
      if (Object.keys(patch).length) await db.from("alerts").update(patch).eq("id", a.id);
    }
  } catch (e) {
    logServerError("sharpen alerts", e);
  }
}

/** Département de l'entreprise, trouvé d'après sa ville ou son code postal s'il manque (petites communes comprises). */
export async function ensureCompanyDepartment(companyId: string): Promise<string | null> {
  const db = createAdminClient();
  const { data: co } = await db.from("companies").select("department_code, city, postal_code").eq("id", companyId).maybeSingle();
  if (!co || co.department_code) return co?.department_code ?? null;
  const dep = resolveDepartment(co.city, co.postal_code);
  if (!dep) return null;
  const { error } = await db.from("companies").update({ department_code: dep }).eq("id", companyId).is("department_code", null);
  if (error) {
    logServerError("company department", error);
    return null;
  }
  return dep;
}

/** Rattrapage quotidien : entreprises sans département dont la commune est connue, puis zone de leurs alertes. */
export async function fillMissingDepartments(): Promise<{ checked: number; resolved: number }> {
  const db = createAdminClient();
  const { data: rows, error } = await db
    .from("companies")
    .select("id, city, postal_code, company_profiles(sectors, skills, intervention_zone), company_members(user_id)")
    .is("department_code", null)
    .eq("is_demo", false)
    .limit(500);
  if (error) throw error;
  let resolved = 0;
  for (const c of rows ?? []) {
    if (!resolveDepartment(c.city, c.postal_code)) continue;
    const department = await ensureCompanyDepartment(c.id);
    if (!department) continue;
    resolved++;
    const p = Array.isArray(c.company_profiles) ? c.company_profiles[0] : c.company_profiles;
    for (const m of c.company_members ?? []) await sharpenAlerts(m.user_id, { sectors: p?.sectors ?? [], skills: p?.skills ?? [], department, zone: p?.intervention_zone });
  }
  return { checked: rows?.length ?? 0, resolved };
}
