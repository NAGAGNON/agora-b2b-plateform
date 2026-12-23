import "server-only";
import { isFeastDay } from "@/lib/weekend";
import { createAdminClient } from "@/lib/supabase/admin";
import { escapeHtml } from "@/lib/email/escape";
import { button, C, note, noteLink, paragraph, sectorBannerUrl, sectorThumbUrl, shell } from "@/lib/email/design";
import { logoUrl } from "@/lib/storage-urls";
import { recipientToken } from "@/lib/outreach/token";
import { siteUrl } from "@/lib/seo";

/**
 * « Le point de la semaine » : chaque vendredi à partir de 18 h (Paris), à chaque membre qui a fait
 * au moins une action sur le site dans la semaine. Uniquement des faits réels : marchés suivis,
 * alertes, résultat des campagnes (entreprises qui ont lu la présentation), et une recommandation
 * sur une action pas encore faite. Ce qui a déjà été cité n'est pas répété la semaine suivante
 * (sauf une date limite proche).
 */

export type RecapMarket = { id: string; title: string; deadline: string | null; isNew: boolean; buyer?: string | null; place?: string | null; daysLeft?: number | null };
export type RecapReco = { title: string; text: string; url: string; label: string; cta?: string };
export type WeeklyRecap = {
  firstName: string | null;
  company: { name: string; logo: string | null; sector: string | null } | null;
  markets: RecapMarket[];
  alerts: { total: number; added: string[] } | null;
  /** Nouveaux marchés de la semaine dans le métier / la zone suivis (faits réels). */
  fresh?: { count: number; scope: string; items: RecapMarket[] } | null;
  campaigns: string[];
  reco: RecapReco | null;
  unsubscribeUrl: string;
};

const dayFmt = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "long", timeZone: "Europe/Paris" });
const sentenceCase = (t: string) => (t === t.toUpperCase() ? t.charAt(0) + t.slice(1).toLowerCase() : t);
const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);
const plural = (n: number, one: string, many: string) => (n > 1 ? many : one);

function parisNow(now = new Date()) {
  const p = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Paris", weekday: "short", hour: "numeric", hour12: false, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(now);
  const g = (t: string) => p.find((x) => x.type === t)?.value ?? "";
  return { weekday: g("weekday"), hour: Number(g("hour")), date: `${g("year")}-${g("month")}-${g("day")}` };
}

/** Le vendredi à partir de 18 h, heure de Paris. */
export function isRecapTime(now = new Date()): boolean {
  const p = parisNow(now);
  return p.weekday === "Fri" && p.hour >= 18;
}

/** Lundi de la semaine (identifiant de la semaine, heure de Paris). */
export function weekStart(now = new Date()): string {
  const d = new Date(`${parisNow(now).date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
}

/** Objet de l'e-mail. */
export function recapSubject(r: WeeklyRecap): string {
  return r.campaigns.length ? "Le point de la semaine : vos marchés et votre campagne" : "Le point de la semaine : vos marchés";
}

const link = (m: RecapMarket) => (m.id.startsWith("o:") ? `/opportunites/${m.id.slice(2)}` : `/dashboard/candidatures/${m.id}`);

function deadlineText(m: RecapMarket): string {
  if (!m.deadline) return "Date limite pas encore publiée par l'acheteur : nous vous prévenons dès qu'elle l'est";
  if (m.daysLeft != null && m.daysLeft <= 10) return `Réponse avant le <strong style="color:#B91C1C">${escapeHtml(m.deadline)}</strong> — plus que ${m.daysLeft} ${plural(m.daysLeft, "jour", "jours")}`;
  return `Réponse avant le <strong style="color:${C.navy}">${escapeHtml(m.deadline)}</strong>${m.daysLeft != null ? ` (dans ${m.daysLeft} jours)` : ""}`;
}

/** Une phrase qui résume la semaine, avec des chiffres réels. */
export function summary(r: WeeklyRecap): string | null {
  const bits: string[] = [];
  if (r.markets.length) bits.push(`${r.markets.length} ${plural(r.markets.length, "marché suivi", "marchés suivis")}`);
  if (r.fresh?.count) bits.push(`${r.fresh.count} ${plural(r.fresh.count, "nouveau marché publié", "nouveaux marchés publiés")} pour ${r.fresh.scope}`);
  if (r.campaigns.length) bits.push(`${r.campaigns.length} ${plural(r.campaigns.length, "campagne en cours", "campagnes en cours")}`);
  return bits.length ? `Votre semaine : ${bits.join(", ")}.` : null;
}

/** Rendu HTML + texte. */
export function renderWeeklyRecap(r: WeeklyRecap, base = siteUrl()): { html: string; text: string } {
  const h2 = (t: string) => `<p style="margin:22px 0 10px;font-size:12px;line-height:16px;color:${C.tealDark};font-weight:700;text-transform:uppercase;letter-spacing:.6px">${escapeHtml(t)}</p>`;
  const thumb = sectorThumbUrl(base, r.company?.sector);
  const market = (m: RecapMarket) =>
    `<tr><td style="padding:0 0 10px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid ${C.border};border-radius:12px;background:#ffffff"><tr>
<td width="62" valign="top" style="padding:12px 0 12px 12px"><img src="${escapeHtml(thumb)}" width="50" height="50" alt="" style="display:block;border:0;width:50px;height:50px;border-radius:10px"></td>
<td valign="top" style="padding:12px 14px">
<a href="${escapeHtml(`${base}${link(m)}`)}" style="font-size:15px;line-height:21px;font-weight:700;color:${C.navy};text-decoration:none">${escapeHtml(cut(sentenceCase(m.title), 140))}</a>
${m.buyer || m.place ? `<p style="margin:4px 0 0;font-size:13px;line-height:18px;color:${C.navy}">${escapeHtml([m.buyer && sentenceCase(m.buyer), m.place].filter(Boolean).join(" · "))}</p>` : ""}
<p style="margin:6px 0 0;font-size:13px;line-height:18px;color:${C.muted}">${deadlineText(m)}${m.isNew ? ` &nbsp;·&nbsp; <span style="color:${C.tealDark};font-weight:700">Ajouté cette semaine</span>` : ""}</p>
</td></tr></table></td></tr>`;

  const parts: string[] = [];
  if (r.company) {
    parts.push(`<table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 0 18px"><tr>
${r.company.logo ? `<td valign="middle" style="padding-right:12px"><img src="${escapeHtml(r.company.logo)}" width="48" height="48" alt="${escapeHtml(r.company.name)}" style="display:block;border:1px solid ${C.border};border-radius:12px;width:48px;height:48px;background:#ffffff"></td>` : ""}
<td valign="middle" style="font-size:16px;line-height:22px;font-weight:700;color:${C.navy}">${escapeHtml(r.company.name)}</td></tr></table>`);
  }
  parts.push(paragraph(`Bonjour${r.firstName ? ` ${escapeHtml(r.firstName)}` : ""},`));
  const sum = summary(r);
  if (sum) parts.push(paragraph(sum));
  if (r.markets.length) {
    parts.push(h2(r.markets.length > 1 ? "Les marchés que vous suivez" : "Le marché que vous suivez"));
    parts.push(`<table role="presentation" width="100%" cellpadding="0" cellspacing="0">${r.markets.map(market).join("")}</table>`);
    parts.push(paragraph(`Nous ${plural(r.markets.length, "suivons ce marché", "suivons ces marchés")} pour vous et vous rappellerons ${plural(r.markets.length, "la date limite", "chaque date limite")} à temps.`));
  }
  if (r.fresh?.items.length) {
    parts.push(h2(`Nouveaux marchés cette semaine : ${r.fresh.scope}`));
    parts.push(`<table role="presentation" width="100%" cellpadding="0" cellspacing="0">${r.fresh.items.map(market).join("")}</table>`);
    if (r.fresh.count > r.fresh.items.length) parts.push(paragraph(`Et ${r.fresh.count - r.fresh.items.length} autres dans votre espace, rubrique Opportunités.`));
  }
  if (r.alerts?.added.length) {
    parts.push(h2(r.alerts.total > 1 ? "Vos alertes" : "Votre alerte"));
    parts.push(paragraph(alertSentence(r.alerts)));
  }
  if (r.campaigns.length) {
    parts.push(h2(r.campaigns.length > 1 ? "Vos campagnes" : "Votre campagne"));
    parts.push(r.campaigns.map(paragraph).join(""));
  }
  if (r.reco) {
    parts.push(`<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:22px 0 6px;border-radius:14px;background-color:${C.navy};background-image:linear-gradient(${C.navy},${C.navy})"><tr><td style="padding:22px 24px">
<p style="margin:0 0 6px;font-size:11px;line-height:16px;color:#5EEAD4;font-weight:700;text-transform:uppercase;letter-spacing:.5px">Notre recommandation</p>
<p style="margin:0 0 8px;font-size:17px;line-height:23px;font-weight:700;color:#ffffff">${escapeHtml(r.reco.title)}</p>
<p style="margin:0;font-size:14px;line-height:21px;color:#DBEAFE">${escapeHtml(r.reco.text)}</p>
</td></tr></table>`);
  }
  parts.push(button(r.reco?.cta ?? "Voir mes marchés", r.reco ? base + r.reco.url : `${base}/dashboard/candidatures`));

  const html = shell({
    base,
    subject: recapSubject(r),
    preheader: r.reco ? r.reco.title : "Vos marchés, vos alertes et la suite.",
    kicker: "Le point de la semaine",
    title: "Le point sur votre semaine",
    heroImage: sectorBannerUrl(base, r.company?.sector),
    body: parts.join(""),
    notes: note(`Vous recevez ce point chaque vendredi car vous utilisez LinkProB2B. ${noteLink("Ne plus le recevoir", r.unsubscribeUrl)}`),
  });
  const text = [
    "Le point sur votre semaine",
    "",
    `Bonjour${r.firstName ? ` ${r.firstName}` : ""},`,
    ...(summary(r) ? ["", summary(r)!] : []),
    ...(r.markets.length ? ["", "Vos marchés suivis :", ...r.markets.map((m) => `- ${sentenceCase(m.title)}${m.buyer ? ` (${m.buyer})` : ""} : ${deadlineText(m).replace(/<[^>]+>/g, "")} — ${base}${link(m)}`)] : []),
    ...(r.fresh?.items.length ? ["", `Nouveaux marchés cette semaine (${r.fresh.scope}) :`, ...r.fresh.items.map((m) => `- ${sentenceCase(m.title)}${m.buyer ? ` (${m.buyer})` : ""} : ${deadlineText(m).replace(/<[^>]+>/g, "")} — ${base}${link(m)}`)] : []),
    ...(r.alerts?.added.length ? ["", alertSentence(r.alerts)] : []),
    ...(r.campaigns.length ? ["", ...r.campaigns] : []),
    ...(r.reco ? ["", `Notre recommandation : ${r.reco.text}`] : []),
    "",
    `${r.reco?.cta ?? "Voir mes marchés"} : ${r.reco ? base + r.reco.url : `${base}/dashboard/candidatures`}`,
    "",
    "L'équipe LinkProB2B",
    "",
    `Ne plus recevoir ce point : ${r.unsubscribeUrl}`,
  ].join("\n");
  return { html, text };
}

export function alertSentence(a: { total: number; added: string[] }): string {
  if (a.added.length === 1)
    return a.total > 1
      ? `Vous avez ajouté cette semaine l'alerte « ${cut(a.added[0], 90)} ». Avec vos ${a.total} alertes, nous surveillons pour vous chaque matin les nouveaux marchés qui vous correspondent.`
      : `Vous avez créé cette semaine l'alerte « ${cut(a.added[0], 90)} ». Nous surveillons pour vous chaque matin les nouveaux marchés qui vous correspondent.`;
  if (a.added.length > 1) return `Vous avez ajouté ${a.added.length} alertes cette semaine. Avec vos ${a.total} alertes, nous surveillons pour vous chaque matin les nouveaux marchés qui vous correspondent.`;
  return a.total > 1
    ? `Nous continuons de surveiller pour vous chaque matin les nouveaux marchés de vos ${a.total} alertes.`
    : "Nous continuons de surveiller pour vous chaque matin les nouveaux marchés de votre alerte.";
}

export const FIRST_WEEK = "2026-11-30";

type Db = ReturnType<typeof createAdminClient>;
type Mentioned = { markets?: string[]; reco?: string[] };

/** Prépare et met en file le point de la semaine (une fois par membre et par semaine). */
export async function queueWeeklyRecaps(opts: { force?: boolean; onlyUserIds?: string[]; dryRun?: boolean } = {}): Promise<{ queued: number; skipped?: string; previews?: { to: string; subject: string; recap: WeeklyRecap }[] }> {
  if (!opts.force && !isRecapTime()) return { queued: 0, skipped: "pas vendredi soir" };
  if (!opts.force && isFeastDay()) return { queued: 0, skipped: "jour de fête" };
  const db = createAdminClient();
  const base = siteUrl();
  const week = weekStart();
  // Premier envoi le vendredi 4 décembre 2026 à 19 h (demande du fondateur)
  if (!opts.force && week < FIRST_WEEK) return { queued: 0, skipped: "premier envoi le 4/12" };
  const since = new Date(Date.now() - 7 * 864e5).toISOString();

  // Membres ayant fait au moins une action dans la semaine
  const { data: ev } = await db.from("analytics_events").select("user_id").gte("created_at", since).not("user_id", "is", null).limit(50_000);
  let ids = [...new Set((ev ?? []).map((e) => e.user_id as string))];
  if (opts.onlyUserIds) ids = ids.filter((i) => opts.onlyUserIds!.includes(i));
  if (!ids.length) return { queued: 0 };

  const { data: done } = await db.from("weekly_recap_sends").select("user_id").eq("week_start", week).in("user_id", ids);
  const already = new Set((done ?? []).map((d) => d.user_id));
  const { data: users } = await db
    .from("users")
    .select("id, email, full_name, notify_email, notify_prefs, status, is_internal, is_demo, platform_role")
    .in("id", ids.filter((i) => !already.has(i)));
  const eligible = (users ?? []).filter(
    (u) => u.email && u.notify_email && u.status === "ACTIVE" && !u.is_internal && !u.is_demo && u.platform_role === "USER" && ((u.notify_prefs ?? {}) as Record<string, unknown>)["point_semaine"] !== false,
  );

  let queued = 0;
  const previews: { to: string; subject: string; recap: WeeklyRecap }[] = [];
  for (const u of eligible) {
    try {
      const { recap, mentioned } = await buildRecap(db, u.id, since, base);
      // Rien de concret à dire : pas d'envoi
      if (!recap.markets.length && !recap.campaigns.length && !recap.reco && !recap.alerts?.added.length && !recap.fresh) continue;
      const subject = recapSubject(recap);
      if (opts.dryRun) {
        previews.push({ to: u.email, subject, recap });
        continue;
      }
      const { error } = await db.from("weekly_recap_sends").insert({ user_id: u.id, week_start: week, mentioned });
      if (error) continue; // déjà envoyé cette semaine
      await db.from("email_outbox").insert({ user_id: u.id, to_email: u.email, template: "weekly_recap", subject, payload: { type: "weekly_recap", recap } });
      queued++;
    } catch {
      // un membre en erreur n'empêche pas les autres
    }
  }
  return opts.dryRun ? { queued, previews } : { queued };
}

async function buildRecap(db: Db, userId: string, since: string, base: string): Promise<{ recap: WeeklyRecap; mentioned: Mentioned }> {
  const nowIso = new Date().toISOString();
  const { data: mem } = await db.from("company_members").select("company_id, companies(id, name, logo_path, status)").eq("user_id", userId).limit(5);
  const co = (mem ?? [])
    .map((m) => (Array.isArray(m.companies) ? m.companies[0] : m.companies) as { id: string; name: string; logo_path: string | null; status: string } | null)
    .find((c) => c && c.status === "ACTIVE") ?? null;
  const { data: prof } = co ? await db.from("company_profiles").select("sectors").eq("company_id", co.id).maybeSingle() : { data: null };
  const sector = ((prof?.sectors ?? []) as string[])[0] ?? null;

  // Ce qui a déjà été cité les semaines passées
  const { data: prev } = await db.from("weekly_recap_sends").select("mentioned").eq("user_id", userId).order("week_start", { ascending: false }).limit(6);
  const seenMarkets = new Set((prev ?? []).flatMap((p) => ((p.mentioned ?? {}) as Mentioned).markets ?? []));
  const seenReco = new Set((prev ?? []).flatMap((p) => ((p.mentioned ?? {}) as Mentioned).reco ?? []));

  // Marchés suivis (Mes candidatures) encore ouverts
  const followedIds = new Set<string>();
  const markets: RecapMarket[] = [];
  if (co) {
    const { data: j } = await db.from("application_journal").select("opportunity_id, created_at").eq("company_id", co.id).order("created_at").limit(2000);
    const first = new Map<string, string>();
    for (const r of j ?? []) if (r.opportunity_id && !first.has(r.opportunity_id)) first.set(r.opportunity_id, r.created_at);
    first.forEach((_, id) => followedIds.add(id));
    if (first.size) {
      const { data: opps } = await db.from("opportunities").select("id, title, response_deadline, status, external_buyer_name, city").in("id", [...first.keys()].slice(0, 200));
      const soon = Date.now() + 10 * 864e5;
      for (const o of (opps ?? []).filter((o) => o.status === "PUBLISHED" && (!o.response_deadline || o.response_deadline > nowIso))) {
        const isNew = (first.get(o.id) ?? "") >= since;
        const dl = o.response_deadline ? new Date(o.response_deadline).getTime() : null;
        // Pas de répétition : déjà cité → seulement si la date limite approche
        if (seenMarkets.has(o.id) && !isNew && !(dl && dl < soon)) continue;
        markets.push({ id: o.id, title: o.title, deadline: o.response_deadline ? dayFmt.format(new Date(o.response_deadline)) : null, isNew, buyer: o.external_buyer_name, place: o.city, daysLeft: dl ? Math.max(0, Math.ceil((dl - Date.now()) / 864e5)) : null });
      }
      markets.sort((a, b) => Number(b.isNew) - Number(a.isNew));
      markets.splice(4);
    }
  }

  // Alertes
  const { data: al } = await db.from("alerts").select("name, created_at, sector_slug, department_code").eq("user_id", userId).eq("is_active", true);
  const alerts = al?.length ? { total: al.length, added: al.filter((a) => a.created_at >= since).map((a) => a.name ?? "Nouveau suivi") } : null;

  // Nouveaux marchés publiés cette semaine dans le métier (et la zone) suivis : faits réels
  let fresh: WeeklyRecap["fresh"] = null;
  const fSectors = [...new Set([...(al ?? []).map((a) => a.sector_slug), sector].filter(Boolean) as string[])];
  const fDeps = [...new Set((al ?? []).map((a) => a.department_code).filter(Boolean) as string[])];
  if (fSectors.length) {
    let q = db.from("opportunities").select("id, title, response_deadline, external_buyer_name, city", { count: "exact" })
      .eq("status", "PUBLISHED").eq("is_demo", false).in("sector_slug", fSectors).gte("published_at", since).gt("response_deadline", nowIso);
    if (fDeps.length) q = q.in("department_code", fDeps);
    const { data: fo, count } = await q.order("response_deadline", { ascending: true }).limit(20);
    const items = (fo ?? []).filter((o) => !followedIds.has(o.id)).slice(0, 3).map((o) => {
      const dl = new Date(o.response_deadline!).getTime();
      return { id: `o:${o.id}`, title: o.title, deadline: dayFmt.format(new Date(dl)), isNew: false, buyer: o.external_buyer_name, place: o.city, daysLeft: Math.max(0, Math.ceil((dl - Date.now()) / 864e5)) };
    });
    if (count && items.length) fresh = { count, scope: fDeps.length ? `votre métier dans votre zone` : `votre métier`, items };
  }

  // Campagnes : entreprises qui ont lu la présentation (jamais le nombre d'e-mails envoyés)
  const campaigns: string[] = [];
  let hasBoost = false;
  if (co) {
    const { data: boosts } = await db.from("visibility_boosts").select("id, ad_title, status, starts_at").eq("company_id", co.id).in("status", ["ACTIVE", "COMPLETED"]);
    hasBoost = Boolean(boosts?.length);
    for (const b of (boosts ?? []).filter((b) => b.status === "ACTIVE")) {
      const name = b.ad_title ? `« ${cut(b.ad_title.replace(new RegExp(`^${co.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*[–-]\\s*`, "i"), ""), 90)} »` : "";
      const { data: oc } = await db.from("outreach_campaigns").select("id").eq("kind", "BOOST").eq("boost_id", b.id);
      const cids = (oc ?? []).map((c) => c.id);
      let read = 0;
      if (cids.length) {
        const { count } = await db.from("outreach_recipients").select("prospect_id", { count: "exact", head: true }).in("campaign_id", cids).or("opened_at.not.is.null,clicked_at.not.is.null");
        read = count ?? 0;
      }
      if (read > 0) campaigns.push(`La présentation de ${co.name} ${name} a été lue par ${read} ${plural(read, "entreprise", "entreprises")}.`.replace(/\s+/g, " "));
      else if (b.starts_at && b.starts_at >= since) campaigns.push(`Votre nouvelle campagne ${name} démarre : ${co.name} sera présentée chaque jour aux entreprises choisies.`.replace(/\s+/g, " "));
    }
  }

  // Recommandation : un marché ouvert consulté cette semaine, pas encore suivi
  let reco: RecapReco | null = null;
  const { data: views } = await db.from("analytics_events").select("properties").eq("user_id", userId).eq("event_name", "view_opportunity").gte("created_at", since).limit(500);
  const counts = new Map<string, number>();
  for (const v of views ?? []) {
    const id = (v.properties as Record<string, unknown> | null)?.["opportunity_id"];
    if (typeof id === "string" && !followedIds.has(id) && !seenReco.has(id)) counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  if (counts.size) {
    const { data: opps } = await db.from("opportunities").select("id, title, response_deadline, status, sector_slug, external_buyer_name, department_code").in("id", [...counts.keys()].slice(0, 200));
    const open = (opps ?? []).filter((o) => o.status === "PUBLISHED" && o.response_deadline && o.response_deadline > new Date(Date.now() + 2 * 864e5).toISOString() && (!fDeps.length || !o.department_code || fDeps.includes(o.department_code)));
    // Priorité au métier de l'entreprise, puis aux plus consultés
    open.sort((a, b) => Number(b.sector_slug === sector) - Number(a.sector_slug === sector) || (counts.get(b.id) ?? 0) - (counts.get(a.id) ?? 0));
    const o = open[0];
    if (o)
      reco = {
        title: `Vous avez regardé ce marché ${(counts.get(o.id) ?? 1) > 1 ? `${counts.get(o.id)} fois` : "cette semaine"} : il est encore ouvert`,
        text: `« ${cut(sentenceCase(o.title), 140)} »${o.external_buyer_name ? `, pour ${o.external_buyer_name}` : ""}. Réponses jusqu'au ${dayFmt.format(new Date(o.response_deadline!))}. En l'ajoutant à vos candidatures, vous avez la liste des pièces à fournir, un planning jour par jour et un rappel avant la date limite.`,
        cta: "Ajouter à mes candidatures",
        url: `/dashboard/candidatures/${o.id}`,
        label: o.id,
      };
  }
  if (!reco && !alerts) reco = { title: "Créez votre alerte", text: "Indiquez votre métier et votre zone : chaque matin, nous vous envoyons les nouveaux marchés qui vous correspondent.", url: "/dashboard/alertes", label: "alerte" };
  if (!reco && co && !hasBoost && !seenReco.has("campagne"))
    reco = { title: `Faites connaître ${co.name}`, text: `Nous pouvons présenter ${co.name} chaque jour à des entreprises susceptibles de faire appel à vous, gratuitement pendant le lancement.`, url: "/dashboard/visibilite", label: "campagne" };
  if (!reco && !co) reco = { title: "Créez la fiche de votre entreprise", text: "En 2 minutes, votre entreprise devient visible des clients qui cherchent un prestataire.", url: "/onboarding/entreprise", label: "fiche" };

  const logo = co ? logoUrl(co.logo_path) : null;
  return {
    recap: {
      // Nom saisi librement (souvent « nom prénom ») : « Bonjour » seul plutôt qu'un prénom erroné
      firstName: null,
      company: co ? { name: co.name, logo: logo ? (logo.startsWith("http") ? logo : base + logo) : null, sector } : null,
      markets,
      alerts,
      fresh,
      campaigns,
      reco,
      unsubscribeUrl: `${base}/api/point-semaine/desabonnement?jeton=${encodeURIComponent(recipientToken(userId))}`,
    },
    mentioned: { markets: markets.map((m) => m.id), reco: reco ? [reco.label] : [] },
  };
}
