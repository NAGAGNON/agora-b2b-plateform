import { mainBuyers } from "@/lib/queries/buyers";
import { duplicateKey, primaryByKey } from "@/lib/duplicates";
import type { MetadataRoute } from "next";
import { FREELANCE_TRADES } from "@/lib/freelance";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { STATIC_PATHS, siteUrl } from "@/lib/seo";
import { publishedGuides } from "@/content/guides";
import { REGIONS } from "@/lib/geo";
import { SPECIALTIES } from "@/lib/landing";
import { RANKING_MIN_AWARDS, WINNER_MIN_AWARDS } from "@/lib/queries/awards";
import { getSubcontractDepartments } from "@/lib/queries/subcontract";
import { SITEMAP_MIN_BUYER_NOTICES, sitemapOfferFilter } from "@/lib/sitemap-rules";

const MIN_INDEXABLE = 3;

// Généré à chaque lecture (les robots le lisent quelques fois par jour) : la version mise en cache
// pendant le build ne contenait que les pages fixes et n'était jamais régénérée (24 adresses en ligne
// le 28/10 au lieu de plusieurs milliers).
// Régénéré toutes les heures en arrière-plan : les robots reçoivent la copie en cache tout de suite
// (la génération complète prenait ~8 s à chaque lecture).
export const revalidate = 3600;

/**
 * Plan du site : pages publiques, opportunités publiées et publiques, entreprises
 * de l'annuaire, et pages secteur / département UNIQUEMENT lorsqu'elles ont du
 * contenu réel (pas de pages vides générées en masse). Données de démonstration exclues.
 */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const base = siteUrl();
  // Pas de date de modification pour les pages fixes : une date toujours « maintenant » serait ignorée par Google
  const entries: MetadataRoute.Sitemap = STATIC_PATHS.map((p) => ({ url: `${base}${p}`, changeFrequency: p === "" ? "daily" : "monthly", priority: p === "" ? 1 : 0.6 }));
  entries.push(...publishedGuides().map((g) => ({ url: `${base}/ressources/${g.slug}`, changeFrequency: "monthly" as const, priority: 0.5 })));
  // Acheteurs publics par région : chaque page acheteur à deux clics de l'annuaire
  entries.push(...[...REGIONS.map((r) => r.slug), "national"].map((slug) => ({ url: `${base}/acheteurs/region/${slug}`, changeFrequency: "daily" as const, priority: 0.6 })));
  // Missions freelance : la rubrique (toujours) et les pages de métier ayant assez d'offres (voir plus bas)
  entries.push({ url: `${base}/independants`, changeFrequency: "daily", priority: 0.6 });

  const url = process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_PUBLISHABLE_KEY ?? process.env.SUPABASE_ANON_KEY;
  if (!url || !key) return entries;
  // Client anonyme : seules les données publiques sont lisibles (RLS).
  // Base lente ou indisponible (préparation du site, incident) : requête abandonnée au bout de 15 s,
  // le plan du site est alors servi avec les pages fixes et régénéré à l'heure suivante.
  const db = createClient<Database>(url, key, {
    auth: { persistSession: false },
    global: { fetch: (input, init) => fetch(input, { ...init, signal: init?.signal ?? AbortSignal.timeout(15_000) }) },
  });
  // Pages de métier des missions freelance : seulement celles qui ont au moins 3 offres en cours (comme leur indexation)
  for (const t of FREELANCE_TRADES) {
    const { data } = await db.rpc("freelance_offers", { p_terms: t.terms, p_limit: 1, p_include_demo: false, p_all_missions: false });
    if (Number(data?.[0]?.total_count ?? 0) >= 3) entries.push({ url: `${base}/independants/${t.slug}`, changeFrequency: "daily", priority: 0.5 });
  }
  // Lecture par pages : l'API de la base renvoie au plus 1000 lignes par requête
  const paged = async <T,>(query: (from: number, to: number) => PromiseLike<{ data: T[] | null }>, maxPages: number) => {
    const all: T[] = [];
    for (let page = 0; page < maxPages; page++) {
      const { data } = await query(page * 1000, page * 1000 + 999);
      all.push(...(data ?? []));
      if ((data ?? []).length < 1000) break;
    }
    return { data: all };
  };
  // Résultats des marchés : page d'accueil, classements avec assez de données, entreprises ayant remporté
  // au moins 2 marchés (les plus actives d'abord, 10 000 au plus pour rester sous 50 000 adresses)
  const { data: awardCounts } = await db.rpc("award_counts");
  const awardTotal = (awardCounts ?? []).reduce((n, c) => n + Number(c.n), 0);
  if (awardTotal >= RANKING_MIN_AWARDS) {
    entries.push({ url: `${base}/resultats`, changeFrequency: "daily", priority: 0.7 });
    const bySector = new Map<string, number>();
    const pairs = new Map<string, number>();
    const byRegion = new Map<string, number>();
    for (const c of awardCounts ?? []) {
      if (c.sector_slug) bySector.set(c.sector_slug, (bySector.get(c.sector_slug) ?? 0) + Number(c.n));
      if (c.region) byRegion.set(c.region, (byRegion.get(c.region) ?? 0) + Number(c.n));
      if (c.sector_slug && c.region) pairs.set(`${c.sector_slug}|${c.region}`, Number(c.n));
    }
    for (const [sector, n] of bySector) if (n >= RANKING_MIN_AWARDS) entries.push({ url: `${base}/resultats/${sector}`, changeFrequency: "weekly", priority: 0.6 });
    for (const r of REGIONS) {
      if ((byRegion.get(r.name) ?? 0) >= RANKING_MIN_AWARDS) entries.push({ url: `${base}/resultats/tous/${r.slug}`, changeFrequency: "weekly", priority: 0.6 });
      for (const sector of bySector.keys()) if ((pairs.get(`${sector}|${r.name}`) ?? 0) >= RANKING_MIN_AWARDS) entries.push({ url: `${base}/resultats/${sector}/${r.slug}`, changeFrequency: "weekly", priority: 0.5 });
    }
    const { data: winners } = await paged((from, to) => db.rpc("top_winners", { p_limit: 10000 }).order("winner_key").range(from, to), 10);
    for (const w of winners) if (Number(w.awards) >= WINNER_MIN_AWARDS) entries.push({ url: `${base}/titulaires/${w.winner_key}`, changeFrequency: "weekly", priority: 0.4 });
  }
  // Sous-traitance : une page par département ayant assez d'entreprises titulaires de marchés de travaux
  for (const d of await getSubcontractDepartments().catch(() => [])) entries.push({ url: `${base}/sous-traitance/${d.dep}`, changeFrequency: "weekly", priority: 0.5 });
  // Opportunités encore ouvertes (date limite non dépassée), un seul fichier : 50 000 adresses au plus
  const nowIso = new Date().toISOString();
  // Disponibilités en ligne des entreprises (hors démonstration)
  const { data: offers } = await db.from("service_offers").select("id, updated_at").eq("status", "PUBLISHED").eq("is_demo", false).gt("expires_at", nowIso).limit(2000);
  for (const o of offers ?? []) entries.push({ url: `${base}/disponibilites/${o.id}`, lastModified: new Date(o.updated_at), changeFrequency: "weekly", priority: 0.4 });
  const soonIso = new Date(Date.now() + 3 * 86_400_000).toISOString();
  const [{ data: opps }, { data: companies }, { data: sectorRows }, { data: deptRows }, { data: articles }, { data: counts }] = await Promise.all([
    paged(
      (from, to) =>
        db.from("opportunities").select("id, updated_at, title, external_buyer_name, published_at").eq("status", "PUBLISHED").eq("visibility", "PUBLIC").eq("is_demo", false)
          // Offres qui ferment dans moins de 3 jours : retirées du plan, Google n'aurait pas le temps de les montrer
          .or(`response_deadline.is.null,response_deadline.gt.${soonIso}`)
          // Tri par utilité : ni projets à venir, ni marchés publics presque terminés (voir sitemap-rules)
          .or(sitemapOfferFilter())
          .order("published_at", { ascending: false }).order("id").range(from, to),
      40,
    ),
    paged(
      (from, to) =>
        db.from("companies").select("slug, updated_at, department_code, company_profiles!inner(is_public, sectors)").eq("status", "ACTIVE").eq("is_demo", false).eq("company_profiles.is_public", true)
          .order("slug").range(from, to),
      5,
    ),
    db.from("sectors").select("slug").eq("is_active", true),
    db.from("departments").select("code, slug, region"),
    paged((from, to) => db.from("articles").select("slug, updated_at").eq("status", "PUBLISHED").order("published_at", { ascending: false }).range(from, to), 5),
    // Plus de 1 000 lignes : lecture complète par tranches (la base en renvoie 1 000 au plus)
    (async () => {
      const rows: { dimension: string; key: string | null; n: number }[] = [];
      for (let page = 0; page < 20; page++) {
        const { data } = await db.rpc("open_opportunity_counts").range(page * 1000, page * 1000 + 999);
        rows.push(...(data ?? []));
        if ((data ?? []).length < 1000) break;
      }
      return { data: rows };
    })(),
  ]);
  // Acheteurs publics avec un historique de 2 annonces ou plus (avec une seule, Google ne les montre presque jamais)
  // Par pages de 1000 (limite de réponse de la base)
  const buyers: { slug: string; last_published_at: string | null; total_count: number }[] = [];
  for (let page = 0; page < 20; page++) {
    // Tri par adresse : sans ordre stable, des acheteurs revenaient deux fois et d'autres manquaient
    const { data } = await db.rpc("public_buyers", { p_limit: 20000, p_offset: 0 }).order("slug").range(page * 1000, page * 1000 + 999);
    buyers.push(...(data ?? []));
    if ((data ?? []).length < 1000) break;
  }
  // Une seule adresse par acheteur (variantes d'écriture regroupées sur la principale)
  for (const b of mainBuyers(buyers.map((x) => ({ ...x, total: Number(x.total_count) })))) if (b.total >= SITEMAP_MIN_BUYER_NOTICES) entries.push({ url: `${base}/acheteurs/${b.slug}`, ...(b.last_published_at ? { lastModified: new Date(b.last_published_at) } : {}), changeFrequency: "daily", priority: 0.6 });
  // Pages d'atterrissage avec suffisamment d'opportunités ouvertes (pas de pages vides)
  const n = (dimension: string, key: string | null) => (counts ?? []).find((c) => c.dimension === dimension && c.key === key)?.n ?? 0;
  const landing = (path: string) => entries.push({ url: `${base}${path}`, changeFrequency: "daily", priority: 0.6 });
  const SECTORS = sectorRows ?? [];
  const DEPARTMENTS = deptRows ?? [];
  // Doublons (même intitulé, même acheteur) : seule la page principale figure au plan du site
  const primaries = primaryByKey(opps ?? []);
  for (const o of opps ?? []) {
    const k = duplicateKey(o);
    if (k && primaries.get(k)?.id !== o.id) continue;
    entries.push({ url: `${base}/opportunites/${o.id}`, lastModified: new Date(o.updated_at), changeFrequency: "weekly", priority: 0.7 });
  }
  for (const a of articles ?? []) entries.push({ url: `${base}/analyses/${a.slug}`, lastModified: new Date(a.updated_at), changeFrequency: "monthly", priority: 0.6 });
  for (const c of companies ?? []) entries.push({ url: `${base}/entreprises/${c.slug}`, lastModified: new Date(c.updated_at), changeFrequency: "monthly", priority: 0.5 });

  // « /opportunites/france » reprend la liste complète : canonique vers /opportunites, absente du plan du site
  for (const r of REGIONS) {
    if (n("region", r.name) < MIN_INDEXABLE) continue;
    landing(`/opportunites/${r.slug}`);
    for (const d of DEPARTMENTS.filter((d) => d.region === r.name)) {
      if (n("department", d.code) < MIN_INDEXABLE) continue;
      landing(`/opportunites/${r.slug}/${d.slug}`);
      // Métier × département : seulement les pages avec un contenu réel
      for (const s of SECTORS) if (n("department_sector", `${d.code}|${s.slug}`) >= MIN_INDEXABLE) landing(`/opportunites/${r.slug}/${d.slug}/${s.slug}`);
    }
    for (const s of SECTORS) if (n("region_sector", `${r.name}|${s.slug}`) >= MIN_INDEXABLE) landing(`/opportunites/${r.slug}/${s.slug}`);
  }
  for (const s of SECTORS) if (n("sector", s.slug) >= MIN_INDEXABLE) landing(`/opportunites/${s.slug}`);
  // Spécialités par métier (recherches réelles relevées dans Google)
  for (const [sector, list] of Object.entries(SPECIALTIES)) for (const x of list) landing(`/opportunites/${sector}/${x.slug}`);
  for (const s of SECTORS) {
    const inSector = (companies ?? []).filter((c) => {
      const prof = c.company_profiles as unknown as { sectors: string[] } | { sectors: string[] }[];
      return (Array.isArray(prof) ? prof : [prof]).some((p) => p.sectors.includes(s.slug));
    });
    // Annuaire : même seuil que les pages d'opportunités (pas de page avec une seule entreprise)
    if (inSector.length >= MIN_INDEXABLE) entries.push({ url: `${base}/entreprises/${s.slug}`, changeFrequency: "weekly", priority: 0.5 });
    for (const d of DEPARTMENTS) {
      if (inSector.filter((c) => c.department_code === d.code).length >= MIN_INDEXABLE) entries.push({ url: `${base}/entreprises/${s.slug}/${d.slug}`, changeFrequency: "weekly", priority: 0.4 });
    }
  }
  // Sécurité : une adresse ne figure qu'une fois, même si une lecture par tranches la renvoie deux fois
  const seen = new Set<string>();
  return entries.filter((e) => !seen.has(e.url) && seen.add(e.url));
}
