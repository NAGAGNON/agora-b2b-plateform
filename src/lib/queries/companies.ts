import "server-only";
import { cache } from "react";
import { createClient } from "@/lib/supabase/server";
import { logServerError } from "@/lib/errors";
import { PAGE_SIZE } from "@/lib/constants";
import { getDepartments, showDemoData } from "@/lib/queries/platform";
import { visitorRpc } from "@/lib/queries/public-cache";
import type { CompanyFilters } from "@/lib/search-params";
import { SECTOR_FAMILIES } from "@/lib/sector-families";

// Mots courants tapés dans la recherche → métiers de l'annuaire (« BTP » trouve les entreprises du bâtiment, pas le texte « BTP »)
const QUERY_SECTORS: { re: RegExp; sectors: string[] }[] = [
  { re: /^(btp|b\.t\.p|batiment|bâtiment|travaux|construction|gros oeuvre|gros œuvre|second oeuvre|second œuvre|maçonnerie|maconnerie)$/i, sectors: ["travaux-btp", "batiment-technique", "ingenierie-etudes"] },
  { re: /^(nettoyage|propreté|proprete|ménage|menage|entretien)$/i, sectors: ["nettoyage-proprete"] },
  { re: /^(transport|logistique|livraison|transporteur)$/i, sectors: ["transport-logistique"] },
  { re: /^(informatique|it|numérique|numerique|digital|développement|developpement|web)$/i, sectors: ["informatique", "cybersecurite", "telecoms"] },
  { re: /^(sécurité|securite|gardiennage|surveillance)$/i, sectors: ["securite-surete"] },
  { re: /^(industrie|industriel|usinage|mécanique|mecanique)$/i, sectors: ["maintenance-industrielle", "fournitures-industrielles", "sous-traitance-industrielle", "electricite-automatisme"] },
  { re: /^(électricité|electricite|électricien|electricien)$/i, sectors: ["electricite-automatisme", "batiment-technique"] },
  { re: /^(espaces verts|paysagiste|jardinage|élagage|elagage)$/i, sectors: ["espaces-verts"] },
  { re: /^(restauration|traiteur|alimentation)$/i, sectors: ["restauration-alimentation"] },
  { re: /^(formation|formateur)$/i, sectors: ["formation"] },
  { re: /^(conseil|consultant)$/i, sectors: ["conseil"] },
  { re: /^(communication|événementiel|evenementiel)$/i, sectors: ["communication-evenementiel"] },
];

const plain = (t: string) => t.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[-'’\s]+/g, " ").trim();

/** « Finistère » tapé dans « Ville ou département » : c'est un département, pas une ville (« Paris » marche dans les deux cas). */
async function withDepartmentName(f: CompanyFilters): Promise<CompanyFilters> {
  if (!f.city || f.department) return f;
  const name = plain(f.city);
  const dep = (await getDepartments()).find((d) => plain(d.name) === name);
  return dep ? { ...f, city: undefined, department: dep.code } : f;
}

export async function searchCompanies(filters: CompanyFilters, pageSize = PAGE_SIZE) {
  const f = await withDepartmentName(filters);
  const qs = !f.sector && !f.family && f.q ? QUERY_SECTORS.find((x) => x.re.test(f.q!.trim())) : undefined;
  if (qs) {
    const r = await runSearch({ ...f, q: undefined }, qs.sectors, pageSize);
    if (r.error || r.total > 0) return r;
  }
  const family = !f.sector && f.family ? SECTOR_FAMILIES.find((x) => x.slug === f.family) : undefined;
  return runSearch(f, family?.sectors, pageSize);
}

async function runSearch(f: CompanyFilters, sectors: string[] | undefined, pageSize: number) {
  const { data, error } = await visitorRpc("search_companies", {
    p_q: f.q,
    p_sector: f.sector,
    p_sectors: sectors,
    p_department: f.department,
    p_city: f.city,
    p_with_photos: f.show === "realisations" || undefined,
    p_certified: f.show === "certifiees" || undefined,
    p_available: f.show === "disponibles" || undefined,
    p_kind: f.kind,
    p_size: f.size,
    p_skills: f.skills.length ? f.skills : undefined,
    p_limit: pageSize,
    p_offset: (f.page - 1) * pageSize,
    p_include_demo: await showDemoData(),
  });
  if (error) {
    logServerError("search_companies", error);
    return { rows: [], total: 0, error: true as const };
  }
  return { rows: data ?? [], total: data?.[0]?.total_count ?? 0, error: false as const };
}

/** Nombre réel d'entreprises visibles dans l'annuaire, par famille de métiers (tuiles par domaine). */
export async function directoryFamilyCounts(): Promise<Map<string, number>> {
  const { data, error } = await visitorRpc("directory_family_counts", {
    p_families: Object.fromEntries(SECTOR_FAMILIES.map((f) => [f.slug, f.sectors])),
    p_include_demo: await showDemoData(),
  });
  if (error) logServerError("directory_family_counts", error);
  return new Map((data ?? []).map((r) => [r.family, Number(r.companies)]));
}

// Partagé entre les métadonnées et la page dans une même requête (une seule lecture)
export const getCompanyBySlug = cache(async (slug: string) => {
  const supabase = await createClient();
  const { data } = await supabase.from("companies").select("*, profile:company_profiles(*)").eq("slug", slug).maybeSingle();
  return data;
});
