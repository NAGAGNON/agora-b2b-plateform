import { prettyName } from "@/lib/outreach/names";
import "server-only";
import { env } from "@/lib/env";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { siteUrl } from "@/lib/seo";
import { LEGAL } from "@/lib/legal";
import { clip, formatDate } from "@/lib/format";
import { fillTemplate, renderCompanyPresentationEmail, renderNeedEmail, renderOutreachEmail, type EmailOpportunity } from "@/lib/outreach/email";
import { freeQuote, reasonFor, rhythm } from "@/lib/outreach/reason";
import { recipientToken } from "@/lib/outreach/token";
import { renderOwnEmail, type OwnStep } from "@/lib/outreach/own-email";

export type Db = SupabaseClient<Database>;

/**
 * Lecture complète d'une liste, page par page : l'API de la base renvoie au plus 1000 lignes
 * par requête (au-delà, la liste serait tronquée sans erreur).
 */
export async function selectAll<T>(page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>, size = 1000): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += size) {
    const { data, error } = await page(from, from + size - 1);
    if (error) throw error;
    out.push(...(data ?? []));
    if (!data || data.length < size) return out;
  }
}

/** Liste d'opposition complète (adresses, domaines, SIREN), en minuscules. */
export async function loadSuppressions(db: Db, kinds: ("EMAIL" | "DOMAIN" | "SIREN")[] = ["EMAIL", "DOMAIN", "SIREN"]) {
  const rows = await selectAll((from, to) => db.from("outreach_suppressions").select("kind, value").in("kind", kinds).order("id").range(from, to));
  const supp = { EMAIL: new Set<string>(), DOMAIN: new Set<string>(), SIREN: new Set<string>() };
  for (const s of rows) supp[s.kind as keyof typeof supp]?.add(s.value.toLowerCase());
  return supp;
}
export type OutreachSettings = Database["public"]["Tables"]["outreach_settings"]["Row"];

export async function loadSettings(db: Db): Promise<OutreachSettings> {
  const { data, error } = await db.from("outreach_settings").select("*").eq("id", true).maybeSingle();
  if (error) throw error;
  if (data) return data;
  const { data: created, error: e2 } = await db.from("outreach_settings").insert({ id: true }).select("*").single();
  if (e2) throw e2;
  return created;
}

/** Libellés des secteurs et des départements (référentiels publics). */
export async function loadReferentials(db: Db) {
  const [{ data: sectors }, { data: departments }] = await Promise.all([
    db.from("sectors").select("slug, label"),
    db.from("departments").select("code, name, region"),
  ]);
  const sectorLabels = new Map((sectors ?? []).map((s) => [s.slug, s.label]));
  const deps = new Map((departments ?? []).map((d) => [d.code, d]));
  return {
    sectorLabel: (slug: string | null) => (slug ? (sectorLabels.get(slug) ?? slug) : null),
    sectorSlugs: [...sectorLabels.keys()],
    department: (code: string | null) => (code ? (deps.get(code) ?? null) : null),
    location: (city: string | null, dept: string | null, region?: string | null) => {
      const d = dept ? deps.get(dept) : null;
      if (city && d) return `${city} (${d.code})`;
      if (d) return `${d.name} (${d.code})`;
      return city ?? region ?? null;
    },
  };
}
export type Referentials = Awaited<ReturnType<typeof loadReferentials>>;

/** Adresses utilisées dans les e-mails et la landing page. */
export function outreachUrls(recipientId: string) {
  const base = siteUrl();
  const t = recipientToken(recipientId);
  return {
    token: t,
    landing: `${base}/opportunites/selection/${t}`,
    landingTracked: `${base}/api/outreach/c/${t}`,
    signup: `${base}/inscription?ref=o.${t}`,
    opportunity: (id: string) => `${base}/api/outreach/c/${t}?o=${id}`,
    pixel: `${base}/api/outreach/o/${t}`,
    unsubscribePage: `${base}/desinscription/${t}`,
    unsubscribeOneClick: `${base}/api/outreach/unsubscribe/${t}`,
  };
}

/** Identification de l'expéditeur (pied de page) — uniquement des informations réelles. */
export function senderLines(): string[] {
  const lines = [
    [LEGAL.companyName ?? LEGAL.brand, LEGAL.legalForm, LEGAL.siret ? `SIRET ${LEGAL.siret}` : null].filter(Boolean).join(" — "),
    LEGAL.address,
    `${LEGAL.website.replace("https://", "")} · contact : ${LEGAL.contactEmail ?? `${LEGAL.website.replace("https://", "")}/contact`}`,
  ];
  return lines.filter((l): l is string => Boolean(l && l.trim()));
}

/** Raisons pour lesquelles l'envoi réel est bloqué (vide si tout est prêt). */
export function realSendBlockers(settings: OutreachSettings): string[] {
  const out: string[] = [];
  if (settings.dry_run) out.push("Le mode simulation est activé (Paramètres).");
  // Interrupteur d'urgence côté serveur : OUTREACH_SEND_ENABLED=false coupe tout envoi réel.
  if (process.env.OUTREACH_SEND_ENABLED === "false") out.push("L'envoi réel est coupé sur le serveur (variable OUTREACH_SEND_ENABLED=false).");
  if (!env.emailTransport || env.emailTransport === "mailpit")
    out.push("Aucun serveur d'envoi configuré : renseignez le SMTP du domaine (SMTP_HOST, SMTP_USER, SMTP_PASSWORD) dans Vercel.");
  return out;
}

export type RecipientBundle = {
  recipient: Database["public"]["Tables"]["outreach_recipients"]["Row"];
  prospect: Database["public"]["Tables"]["outreach_prospects"]["Row"];
  campaign: Pick<Database["public"]["Tables"]["outreach_campaigns"]["Row"], "id" | "subject_template" | "intro_template" | "campaign_date" | "kind">;
  opportunities: {
    id: string;
    title: string;
    summary: string | null;
    description: string;
    sector_slug: string | null;
    city: string | null;
    department_code: string | null;
    region: string | null;
    response_deadline: string | null;
    external_buyer_name: string | null;
    status: string;
    budget_min?: number | null;
    budget_max?: number | null;
    budget_visible?: boolean;
    company?: { name: string } | null;
    source: { name: string | null; reference: string | null; url: string | null } | null;
    score: number;
    reasons: string[];
    excluded: boolean;
  }[];
};

type SourceRow = { is_primary: boolean; external_id: string | null; original_url: string | null; external_source: { name: string } | null };

/** Destinataires d'une campagne avec leurs opportunités (lecture groupée). */
export async function loadRecipientBundles(db: Db, recipientIds: string[]): Promise<RecipientBundle[]> {
  if (recipientIds.length === 0) return [];
  const out: RecipientBundle[] = [];
  for (let i = 0; i < recipientIds.length; i += 100) {
    const ids = recipientIds.slice(i, i + 100);
    const { data, error } = await db
      .from("outreach_recipients")
      .select(
        "*, prospect:outreach_prospects(*), campaign:outreach_campaigns(id, subject_template, intro_template, campaign_date, kind), items:outreach_recipient_opportunities(score, reasons, excluded, position, opportunity:opportunities(id, title, summary, description, sector_slug, city, department_code, region, response_deadline, external_buyer_name, status, origin, budget_min, budget_max, budget_visible, company:companies(name), source:opportunity_sources(is_primary, external_id, original_url, external_source:external_sources(name))))",
      )
      .in("id", ids);
    if (error) throw error;
    for (const r of data ?? []) {
      const { prospect, campaign, items, ...recipient } = r as unknown as RecipientBundle["recipient"] & {
        prospect: RecipientBundle["prospect"];
        campaign: RecipientBundle["campaign"];
        items: {
          score: number;
          reasons: string[];
          excluded: boolean;
          position: number;
          opportunity: (Omit<RecipientBundle["opportunities"][number], "source" | "score" | "reasons" | "excluded"> & {
            origin: string;
            source: SourceRow | SourceRow[] | null;
          }) | null;
        }[];
      };
      out.push({
        recipient,
        prospect,
        campaign,
        opportunities: (items ?? [])
          .filter((it) => it.opportunity)
          .sort((a, b) => a.position - b.position)
          .map((it) => {
            const { source: raw, origin, ...o } = it.opportunity!;
            const source = (Array.isArray(raw) ? raw : raw ? [raw] : []).sort((x, y) => Number(y.is_primary) - Number(x.is_primary))[0];
            return {
              ...o,
              source:
                origin !== "EXTERNAL"
                  ? { name: "Entreprise inscrite sur LinkProB2B", reference: null, url: null }
                  : source
                    ? { name: source.external_source?.name ?? null, reference: source.external_id, url: source.original_url }
                    : null,
              score: it.score,
              reasons: it.reasons,
              excluded: it.excluded,
            };
          }),
      });
    }
  }
  return out;
}

/** Variables des modèles d'objet et d'introduction. */
export function templateVars(b: RecipientBundle, ref: Referentials, opps: RecipientBundle["opportunities"]): Record<string, string> {
  const n = opps.length;
  const counts = new Map<string, number>();
  for (const o of opps) if (o.sector_slug) counts.set(o.sector_slug, (counts.get(o.sector_slug) ?? 0) + 1);
  const topSector = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  const sector = ref.sectorLabel(topSector) ?? "votre secteur";
  const depts = new Set(opps.map((o) => o.department_code).filter(Boolean));
  const regions = new Set(opps.map((o) => o.region).filter(Boolean));
  const d = depts.size === 1 ? ref.department([...depts][0]!) : null;
  const zone = d ? `${d.name} (${d.code})` : regions.size === 1 ? [...regions][0]! : "France";
  return {
    entreprise: b.prospect.name,
    nombre: String(n),
    nombre_opportunites: `${n} opportunité${n > 1 ? "s" : ""}`,
    s: n > 1 ? "s" : "",
    ent: n > 1 ? "ent" : "",
    secteur: sector,
    secteur_phrase: topSector ? ` dans le secteur ${sector.toLowerCase()}` : "",
    zone,
    zone_phrase: d ? ` dans le département ${d.name} (${d.code})` : regions.size === 1 ? ` en ${[...regions][0]}` : "",
  };
}

/** E-mail complet d'un destinataire (aperçu ou envoi). */
export function buildEmail(b: RecipientBundle, ref: Referentials, { withPixel = true }: { withPixel?: boolean } = {}) {
  if (b.campaign.kind === "NEED") return buildNeedEmail(b, ref, { withPixel });
  if (b.campaign.kind === "BOOST") return buildPresentationEmail(b);
  if (b.campaign.kind === "OWN") return buildOwnEmail(b);
  const urls = outreachUrls(b.recipient.id);
  const opps = b.opportunities.filter((o) => !o.excluded);
  const vars = templateVars(b, ref, opps);
  const subject = fillTemplate(b.recipient.subject ?? b.campaign.subject_template, vars);
  const intro = fillTemplate(b.recipient.intro ?? b.campaign.intro_template, vars);
  const items: EmailOpportunity[] = opps.map((o) => ({
    id: o.id,
    title: o.title,
    sector: ref.sectorLabel(o.sector_slug),
    sectorSlug: o.sector_slug,
    location: ref.location(o.city, o.department_code, o.region),
    deadline: o.response_deadline ? formatDate(o.response_deadline) : null,
    summary: clip((o.summary ?? o.description).replace(/\s+/g, " "), 180),
    source: o.source?.name ?? null,
    url: urls.opportunity(o.id),
  }));
  const activity = b.prospect.naf_label ?? (b.prospect.naf_code ? `code NAF ${b.prospect.naf_code}` : vars.secteur.toLowerCase());
  const email = renderOutreachEmail({
    companyName: b.prospect.name,
    subject,
    intro,
    opportunities: items,
    landingUrl: urls.landingTracked,
    signupUrl: urls.signup,
    unsubscribeUrl: urls.unsubscribePage,
    pixelUrl: withPixel ? urls.pixel : undefined,
    siteUrl: siteUrl(),
    reason: `Vous recevez ce message car l'activité de ${b.prospect.name}${activity ? ` (${activity})` : ""}${b.prospect.department_code ? ` et sa localisation (${b.prospect.department_code})` : ""} correspondent aux opportunités ci-dessus. Il s'agit d'une sélection ponctuelle : nous limitons volontairement la fréquence de ces envois.`,
    dataSource: `Coordonnées professionnelles de votre entreprise : ${b.prospect.source}${b.prospect.email_source && !b.prospect.email_source.toLowerCase().startsWith(b.prospect.source.toLowerCase().split(" (")[0]) ? ` ; adresse e-mail : ${b.prospect.email_source}` : ""}.`,
    sender: senderLines(),
  });
  return { ...email, urls, opportunities: items };
}

/** Opportunité encore ouverte (publiée, échéance non dépassée). */
export function isStillOpen(o: { status: string; response_deadline: string | null }): boolean {
  return o.status === "PUBLISHED" && (!o.response_deadline || new Date(o.response_deadline).getTime() > Date.now());
}

/** Début (00:00 UTC) de la fenêtre des `days` derniers jours, aujourd'hui inclus. */
export function windowStart(days: number): Date {
  const d = new Date(Date.now() - (days - 1) * 86_400_000);
  d.setUTCHours(0, 0, 0, 0);
  return d;
}

/** Fiche de l'entreprise présentée (offre « Visibilité »), enregistrée sur la campagne au moment de sa création. */
export type PresentedCompany = {
  name: string;
  slug: string;
  tagline: string | null;
  city: string | null;
  activities: string[];
  description: string | null;
  sectorSlug: string | null;
  /** Annonce de la campagne, relue et validée par l'équipe (sinon : fiche de l'entreprise) */
  headline?: string | null;
  points?: string[];
  /** Personne qui signe (nom saisi par le client), sinon absent */
  person?: string | null;
  /** Réalisation concrète donnée par le client (relue par l'équipe) */
  proof?: string | null;
  freebie?: string | null;
};

/** « CHATEAUBOURG » → « Chateaubourg », « SAINT-MALO » → « Saint-Malo » */
const cityCase = (c: string) => (c === c.toUpperCase() ? c.toLowerCase().replace(/(^|[\s'-])(\p{L})/gu, (_, a: string, l: string) => a + l.toUpperCase()) : c);

/**
 * Métier annoncé dans l'objet : celui que l'entreprise cite au début de son annonce ou de sa phrase de présentation.
 * Plusieurs métiers déclarés et aucun cité : pas de métier dans l'objet, plutôt qu'un métier qui ne correspond pas au texte.
 */
export function subjectActivity(activities: string[], texts: (string | null | undefined)[]): string | null {
  const precise = activities.filter((a) => !/^services aux entreprises$/i.test(a));
  if (precise.length <= 1) return precise[0] ?? activities[0] ?? null;
  const plain = (x: string) => x.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const start = plain(texts.find((t) => t?.trim()) ?? "").slice(0, 60);
  const cited = precise
    .map((a) => ({ a, at: Math.min(Infinity, ...plain(a).split(/[^a-z]+/).filter((w) => w.length >= 5).map((w) => start.indexOf(w.slice(0, Math.max(5, w.length - 2)))).filter((i) => i >= 0)) }))
    .sort((x, y) => x.at - y.at)[0];
  return cited.at === Infinity ? null : cited.a;
}

/**
 * Ce qui change d'un destinataire à l'autre : raison concrète, objet et offre. Tout vient des textes du client
 * (annonce, fiche) et de l'activité publique du destinataire ; sans correspondance, rédaction générale.
 */
export function tailor(p: PresentedCompany, to: { name: string; naf: string | null; label?: string | null; city: string | null; variant?: number | null }) {
  const texts = [p.headline, p.tagline, p.description, ...(p.points ?? [])].map((t) => t?.trim() || null);
  const reason = reasonFor({ sector: p.sectorSlug, texts, naf: to.naf, label: `${to.name} ${to.label ?? ""}`, city: to.city ? cityCase(to.city) : null });
  const what = subjectActivity(p.activities, [p.headline, p.tagline]);
  const names = `${prettyName(to.name).slice(0, 40)} x ${prettyName(p.name)}`;
  // Test de deux versions d'objet (méthode lemlist) : A = le besoin du destinataire (sinon métier et ville), B = « Destinataire x Entreprise »
  const subject = to.variant === 2 ? names : (reason?.subject ?? (what ? `${what}${p.city ? ` à ${p.city}` : ""}` : names));
  return { reason, rhythm: rhythm(texts), freebie: p.freebie ?? freeQuote(texts), subject: subject.slice(0, 70) };
}

/** Objet du premier e-mail, gardé à l'envoi : les relances le reprennent (« Re: … »). Les anciens « Client pour X » n'ont jamais été envoyés tels quels. */
export const sentSubject = (b: Pick<RecipientBundle, "recipient">) => {
  const s = b.recipient.subject?.trim();
  return (b.recipient.sequence_step ?? 1) > 1 && s && !s.includes(" pour ") ? s : null;
};

/** E-mail de présentation d'une entreprise inscrite (offre « Visibilité » en cours). */
function buildPresentationEmail(b: RecipientBundle) {
  const urls = outreachUrls(b.recipient.id);
  let p: PresentedCompany;
  try {
    p = JSON.parse(b.campaign.intro_template) as PresentedCompany;
  } catch {
    p = { name: "Une entreprise", slug: "", tagline: null, city: null, activities: [], description: null, sectorSlug: null };
  }
  const activity = b.prospect.naf_label ?? (b.prospect.naf_code ? `code NAF ${b.prospect.naf_code}` : "");
  // Métier le plus précis d'abord (« Nettoyage » plutôt que « Services aux entreprises »)
  const generic = /^services aux entreprises$/i;
  p = { ...p, city: p.city ? cityCase(p.city) : null, activities: [...p.activities.filter((a) => !generic.test(a)), ...p.activities.filter((a) => generic.test(a))] };
  const t = tailor(p, { name: b.prospect.name, naf: b.prospect.naf_code ?? b.prospect.naf_hint, label: b.prospect.naf_label, city: b.prospect.city, variant: b.recipient.variant });
  // Relance : même objet et même sujet que le premier e-mail ; un premier e-mail parti avant cette rédaction garde l'ancienne
  const step = Math.min(4, Math.max(1, b.recipient.sequence_step ?? 1)) as 1 | 2 | 3 | 4;
  const kept = sentSubject(b);
  const old = step > 1 && !kept;
  const what = subjectActivity(p.activities, [p.headline, p.tagline]);
  const oldSubject = b.recipient.variant === 2 || !what ? `${prettyName(b.prospect.name).slice(0, 40)} x ${prettyName(p.name)}` : `${what}${p.city ? ` à ${p.city}` : ""}`;
  const email = renderCompanyPresentationEmail({
    companyName: b.prospect.name,
    recipient: { activity: b.prospect.naf_label ?? null, city: b.prospect.city ? cityCase(b.prospect.city) : null, icebreaker: b.prospect.icebreaker, publicAwards: b.prospect.public_awards_count },
    reason: old ? null : t.reason,
    rhythm: t.rhythm,
    step,
    displayUrl: p.slug ? `${siteUrl().replace(/^https?:\/\//, "")}/entreprises/${p.slug}` : undefined,
    subject: kept ?? (old ? oldSubject.slice(0, 70) : t.subject),
    presented: { ...p, url: p.slug ? `${urls.landingTracked}?p=1` : `${siteUrl()}/entreprises`, freebie: t.freebie, description: p.description ? clip(p.description, 260) : null },
    replyReaches: true,
    unsubscribeUrl: urls.unsubscribePage,
    pixelUrl: undefined, // aucun pixel de suivi (méthode lemlist)
    siteUrl: siteUrl(),
    notice: `Vous recevez ce message car l'activité de l'entreprise ${prettyName(b.prospect.name.replace(/^entreprise\s+/i, ""))}${activity ? ` (${activity})` : ""}${b.prospect.department_code ? ` et sa localisation (${b.prospect.department_code})` : ""} correspondent aux entreprises que ${prettyName(p.name)} souhaite rencontrer. Au plus 3 messages, puis plus rien.`,
    dataSource: `Coordonnées professionnelles de votre entreprise : ${b.prospect.source}${b.prospect.email_source && !b.prospect.email_source.toLowerCase().startsWith(b.prospect.source.toLowerCase().split(" (")[0]) ? ` ; adresse e-mail : ${b.prospect.email_source}` : ""}.`,
    sender: senderLines(),
  });
  return { ...email, urls, opportunities: [] as EmailOpportunity[], senderName: p.slug ? (p.person ? `${prettyName(p.person)} | ${prettyName(p.name)}` : prettyName(p.name)).replace(/[<>"]/g, "").slice(0, 60) : undefined };
}

/** Prospection de LinkProB2B pour elle-même : un marché ouvert, cité dans un message court (own-email.ts). */
function buildOwnEmail(b: RecipientBundle) {
  const urls = outreachUrls(b.recipient.id);
  const o = b.opportunities.filter((x) => !x.excluded)[0];
  const email = renderOwnEmail({
    step: Math.min(4, Math.max(1, b.recipient.sequence_step ?? 1)) as OwnStep,
    companyName: b.prospect.name,
    city: b.prospect.city,
    naf: b.prospect.naf_code || b.prospect.naf_hint,
    market: { title: o?.title ?? "", buyer: o?.external_buyer_name ?? "Un acheteur public", deadline: o?.response_deadline ?? null },
    link: o ? urls.opportunity(o.id) : urls.landingTracked,
    displayLink: `${siteUrl().replace(/^https?:\/\//, "")}/opportunites`,
    unsubscribeUrl: urls.unsubscribePage,
    dataSource: `Coordonnées professionnelles de votre entreprise : ${b.prospect.source}${b.prospect.email_source && !b.prospect.email_source.toLowerCase().startsWith(b.prospect.source.toLowerCase().split(" (")[0]) ? ` ; adresse e-mail : ${b.prospect.email_source}` : ""}.`,
    sender: senderLines(),
  });
  return { ...email, urls, opportunities: [] as EmailOpportunity[] };
}

/** E-mail d'une campagne dédiée à un besoin (une seule annonce, action « Envoyer un message »). */
function buildNeedEmail(b: RecipientBundle, ref: Referentials, { withPixel }: { withPixel: boolean }) {
  const urls = outreachUrls(b.recipient.id);
  const o = b.opportunities.filter((x) => !x.excluded)[0];
  const vars = templateVars(b, ref, o ? [o] : []);
  const item: EmailOpportunity = {
    id: o?.id ?? "",
    title: o?.title ?? "",
    sector: ref.sectorLabel(o?.sector_slug ?? null),
    sectorSlug: o?.sector_slug ?? null,
    location: o ? ref.location(o.city, o.department_code, o.region) : null,
    deadline: o?.response_deadline ? formatDate(o.response_deadline) : null,
    summary: o ? clip((o.summary ?? o.description).replace(/\s+/g, " "), 260) : null,
    source: null,
    url: o ? urls.opportunity(o.id) : urls.landingTracked,
  };
  const company = Array.isArray(o?.company) ? o?.company[0] : o?.company;
  const budget = o?.budget_visible ? budgetLabel(o.budget_min ?? null, o.budget_max ?? null) : null;
  const activity = b.prospect.naf_label ?? (b.prospect.naf_code ? `code NAF ${b.prospect.naf_code}` : vars.secteur.toLowerCase());
  const subject = fillTemplate(b.recipient.subject ?? "Besoin publié : {titre}", { ...vars, titre: clip(item.title, 80) });
  const email = renderNeedEmail({
    companyName: b.prospect.name,
    subject,
    activity,
    need: { ...item, budget, buyer: company?.name ?? null },
    messageUrl: o ? `${urls.opportunity(o.id)}&m=1` : urls.landingTracked,
    unsubscribeUrl: urls.unsubscribePage,
    pixelUrl: withPixel ? urls.pixel : undefined,
    siteUrl: siteUrl(),
    reason: `Vous recevez ce message car l'activité de ${b.prospect.name}${activity ? ` (${activity})` : ""}${b.prospect.department_code ? ` et sa localisation (${b.prospect.department_code})` : ""} correspondent à ce besoin. Il s'agit d'un message ponctuel : nous limitons volontairement la fréquence de ces envois.`,
    dataSource: `Coordonnées professionnelles de votre entreprise : ${b.prospect.source}${b.prospect.email_source && !b.prospect.email_source.toLowerCase().startsWith(b.prospect.source.toLowerCase().split(" (")[0]) ? ` ; adresse e-mail : ${b.prospect.email_source}` : ""}.`,
    sender: senderLines(),
  });
  return { ...email, urls, opportunities: [item] };
}

const euros = (n: number) => `${new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 0 }).format(n)} €`;
/** Budget lisible, seulement s'il a été indiqué. */
export function budgetLabel(min: number | null, max: number | null): string | null {
  if (min && max) return min === max ? euros(min) : `${euros(min)} à ${euros(max)}`;
  if (max) return `jusqu'à ${euros(max)}`;
  if (min) return `à partir de ${euros(min)}`;
  return null;
}

/**
 * Aperçu, pour le client, des 3 e-mails de sa campagne tels qu'ils partent (même rédaction),
 * adressés à une entreprise réellement contactée (ou à un exemple). Rien n'est envoyé.
 */
export function presentationPreview(introTemplate: string, prospect: { name: string; city: string | null; naf?: string | null }): { step: 1 | 2 | 3; subject: string; text: string }[] {
  let p: PresentedCompany;
  try {
    p = JSON.parse(introTemplate) as PresentedCompany;
  } catch {
    return [];
  }
  const generic = /^services aux entreprises$/i;
  p = { ...p, city: p.city ? cityCase(p.city) : null, activities: [...p.activities.filter((a) => !generic.test(a)), ...p.activities.filter((a) => generic.test(a))] };
  const t = tailor(p, { name: prospect.name, naf: prospect.naf ?? null, city: prospect.city });
  return ([1, 2, 3] as const).map((step) => {
    const mail = renderCompanyPresentationEmail({
      companyName: prospect.name,
      recipient: { activity: null, city: prospect.city ? cityCase(prospect.city) : null },
      reason: t.reason,
      rhythm: t.rhythm,
      step,
      displayUrl: p.slug ? `${siteUrl().replace(/^https?:\/\//, "")}/entreprises/${p.slug}` : undefined,
      subject: t.subject,
      presented: { ...p, freebie: t.freebie, url: p.slug ? `${siteUrl()}/entreprises/${p.slug}` : `${siteUrl()}/entreprises`, description: p.description ? clip(p.description, 260) : null },
      replyReaches: true,
      unsubscribeUrl: `${siteUrl()}/desinscription`,
      pixelUrl: undefined,
      siteUrl: siteUrl(),
      notice: "",
      dataSource: "",
      sender: [],
    });
    return { step, subject: mail.subject, text: mail.text.split("\n--")[0].trim() };
  });
}
