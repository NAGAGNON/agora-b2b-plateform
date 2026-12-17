import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { DEPARTMENT_NAMES } from "@/lib/departments";
import { departmentFromPostcode } from "@/lib/geo";
import { USER_AGENT } from "@/lib/outreach/enrich";
import { logServerError } from "@/lib/errors";

/**
 * Adresses e-mail publiées par les entreprises elles-mêmes sur OpenStreetMap (données ouvertes, ODbL),
 * récupérées département par département via l'API Overpass. Écarte les organismes publics
 * (mairies, écoles, santé, associations…). Ne remplace jamais une adresse existante.
 */
type Db = ReturnType<typeof createAdminClient>;
const ENDPOINTS = [
  "https://overpass-api.de/api/interpreter",
  "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
  "https://overpass.private.coffee/api/interpreter",
];
const REFRESH_DAYS = 30;
const EMAIL = /^[\w.+-]+@[\w-]+(\.[\w-]+)+$/;
const PUBLIC_AMENITY = new Set(["townhall", "school", "fire_station", "police", "library", "kindergarten", "college", "university", "place_of_worship", "hospital", "clinic", "doctors", "dentist", "pharmacy", "social_facility", "post_office", "community_centre", "courthouse", "prison", "grave_yard", "public_building", "childcare", "social_centre", "arts_centre", "music_school", "language_school", "driving_school", "nursing_home", "veterinary", "bank", "atm", "embassy", "shelter", "toilets", "recycling", "waste_disposal", "parking", "bus_station", "ferry_terminal"]);
const PUBLIC_OFFICE = new Set(["government", "association", "religion", "ngo", "political_party", "diplomatic", "educational_institution", "charity", "union", "foundation"]);
const PUBLIC_EMAIL = /(mairie|commune|ville-|cc-|agglo|departement|region|ecole|college|lycee|\.gouv\.fr|ac-[a-z]+\.fr|paroisse|diocese|asso)/i;
const CATEGORY_KEYS = ["craft", "office", "shop", "amenity", "tourism", "industrial", "healthcare"];

export type OsmRow = { n: string; e: string; s: string | null; pc: string | null; c: string | null; d: string | null; w: string | null; p: string | null; sec: string | null };

/** Métier LinkPro déduit de la catégorie OpenStreetMap (sert au ciblage des campagnes). */
const SECTOR_BY_TAG: Record<string, string> = {
  "amenity=restaurant": "restauration-alimentation", "amenity=fast_food": "restauration-alimentation", "amenity=cafe": "restauration-alimentation",
  "amenity=bar": "restauration-alimentation", "amenity=pub": "restauration-alimentation", "amenity=food_court": "restauration-alimentation",
  "shop=bakery": "restauration-alimentation", "shop=butcher": "restauration-alimentation", "shop=deli": "restauration-alimentation",
  "shop=pastry": "restauration-alimentation", "shop=chocolate": "restauration-alimentation", "shop=farm": "restauration-alimentation",
  "shop=wine": "restauration-alimentation", "shop=alcohol": "restauration-alimentation", "shop=cheese": "restauration-alimentation",
  "shop=supermarket": "restauration-alimentation", "shop=convenience": "restauration-alimentation", "shop=greengrocer": "restauration-alimentation",
  "craft=winery": "restauration-alimentation", "craft=brewery": "restauration-alimentation", "craft=caterer": "restauration-alimentation",
  "tourism=hotel": "restauration-alimentation", "tourism=guest_house": "restauration-alimentation", "tourism=camp_site": "restauration-alimentation",
  "tourism=chalet": "restauration-alimentation", "tourism=apartment": "restauration-alimentation", "tourism=motel": "restauration-alimentation",
  "office=insurance": "assurances-finance", "office=financial": "assurances-finance", "office=financial_advisor": "assurances-finance",
  "office=tax_advisor": "assurances-finance", "office=accountant": "assurances-finance",
  "office=company": "services-aux-entreprises", "office=estate_agent": "services-aux-entreprises", "office=employment_agency": "services-aux-entreprises",
  "office=consulting": "services-aux-entreprises", "office=lawyer": "services-aux-entreprises", "office=notary": "services-aux-entreprises",
  "office=it": "services-aux-entreprises", "office=coworking": "services-aux-entreprises", "office=property_management": "services-aux-entreprises",
  "office=architect": "ingenierie-etudes", "office=engineer": "ingenierie-etudes", "office=surveyor": "ingenierie-etudes", "office=geodesist": "ingenierie-etudes",
  "office=advertising_agency": "communication-evenementiel", "office=graphic_design": "communication-evenementiel", "craft=photographer": "communication-evenementiel",
  "office=logistics": "transport-logistique", "office=moving_company": "transport-logistique", "shop=car_repair": "transport-logistique",
  "craft=electrician": "electricite-automatisme", "craft=hvac": "batiment-technique", "craft=plumber": "batiment-technique", "craft=heating_engineer": "batiment-technique",
  "craft=carpenter": "travaux-btp", "craft=builder": "travaux-btp", "craft=roofer": "travaux-btp", "craft=painter": "travaux-btp", "craft=tiler": "travaux-btp",
  "craft=stonemason": "travaux-btp", "craft=plasterer": "travaux-btp", "craft=window_construction": "travaux-btp", "craft=joiner": "travaux-btp", "craft=metal_construction": "travaux-btp",
  "craft=gardener": "espaces-verts", "craft=landscaper": "espaces-verts", "shop=garden_centre": "espaces-verts",
  "craft=cleaning": "nettoyage-proprete", "shop=dry_cleaning": "nettoyage-proprete", "shop=laundry": "nettoyage-proprete",
  "shop=doityourself": "fournitures-industrielles", "shop=hardware": "fournitures-industrielles", "shop=trade": "fournitures-industrielles",
  "craft=locksmith": "securite-surete", "office=security": "securite-surete",
};
export function osmSector(tags: Record<string, string>): string | null {
  if (tags.industrial) return "sous-traitance-industrielle";
  for (const k of CATEGORY_KEYS) if (tags[k]) return SECTOR_BY_TAG[`${k}=${tags[k]}`] ?? null;
  return null;
}

/** Transforme les éléments OpenStreetMap d'un département en fiches d'entreprise (organismes publics exclus). */
export function osmRows(elements: { tags?: Record<string, string> }[], department: string): OsmRow[] {
  const seen = new Set<string>();
  const rows: OsmRow[] = [];
  for (const el of elements) {
    const t = el.tags ?? {};
    const raw = (t.email ?? t["contact:email"] ?? "").split(";")[0].trim().toLowerCase();
    if (!EMAIL.test(raw) || PUBLIC_EMAIL.test(raw) || seen.has(raw)) continue;
    const key = CATEGORY_KEYS.find((k) => t[k]);
    if (!key || key === "healthcare" || !t.name) continue;
    if (key === "amenity" && PUBLIC_AMENITY.has(t.amenity)) continue;
    if (key === "office" && PUBLIC_OFFICE.has(t.office)) continue;
    if (key === "tourism" && t.tourism === "information") continue;
    seen.add(raw);
    const siret = (t["ref:FR:SIRET"] ?? "").replace(/\D/g, "");
    const pc = (t["addr:postcode"] ?? "").trim();
    rows.push({
      n: t.name.slice(0, 200),
      e: raw,
      s: siret.length === 14 ? siret : null,
      pc: /^\d{5}$/.test(pc) ? pc : null,
      c: t["addr:city"]?.slice(0, 100) || null,
      d: departmentFromPostcode(pc) ?? department,
      w: (t.website ?? t["contact:website"])?.slice(0, 300) || null,
      p: (t.phone ?? t["contact:phone"])?.slice(0, 40) || null,
      sec: osmSector(t),
    });
  }
  return rows;
}

async function overpass(department: string, deadline: number): Promise<{ tags?: Record<string, string> }[] | null> {
  const q = `[out:json][timeout:90];area["boundary"="administrative"]["admin_level"="6"]["ref:INSEE"="${department}"]->.a;(nwr["email"](area.a);nwr["contact:email"](area.a););out tags;`;
  const failures: string[] = [];
  for (const url of ENDPOINTS) {
    const left = deadline - Date.now();
    if (left < 20_000) return null;
    try {
      // Les serveurs Overpass refusent les requêtes sans identification (User-Agent)
      const res = await fetch(url, { method: "POST", headers: { "User-Agent": USER_AGENT, Accept: "application/json" }, body: new URLSearchParams({ data: q }), signal: AbortSignal.timeout(Math.min(left, 110_000)) });
      if (!res.ok || !(res.headers.get("content-type") ?? "").includes("json")) {
        failures.push(`${new URL(url).host} ${res.status}`);
        continue;
      }
      const j = (await res.json()) as { elements?: { tags?: Record<string, string> }[] };
      if (Array.isArray(j.elements)) return j.elements;
    } catch (e) {
      failures.push(`${new URL(url).host} ${e instanceof Error ? e.name : "erreur"}`);
    }
  }
  if (failures.length) logServerError("osm overpass", new Error(`Département ${department} : ${failures.join(", ")}`));
  return null;
}

/** Traite les départements jamais importés ou les plus anciens (un passage complet par mois). */
export async function importOsmEmails(db: Db, opts: { deadline: number; max?: number }) {
  const { data: state } = await db.from("osm_import_state").select("department_code, done_at");
  const doneAt = new Map((state ?? []).map((s) => [s.department_code, s.done_at ? new Date(s.done_at).getTime() : 0]));
  const fresh = Date.now() - REFRESH_DAYS * 86_400_000;
  const queue = Object.keys(DEPARTMENT_NAMES)
    .filter((d) => (doneAt.get(d) ?? 0) < fresh)
    .sort((a, b) => (doneAt.get(a) ?? 0) - (doneAt.get(b) ?? 0));
  const out: { department: string; found: number; added: number }[] = [];
  for (const d of queue.slice(0, opts.max ?? 3)) {
    const elements = await overpass(d, opts.deadline);
    if (!elements) break;
    const rows = osmRows(elements, d);
    let added = 0;
    for (let i = 0; i < rows.length; i += 500) {
      const { data, error } = await db.rpc("import_osm_prospects", { batch: rows.slice(i, i + 500) });
      if (error) throw error;
      const r = (data ?? {}) as Record<string, number>;
      added += (r.updated ?? 0) + (r.new_siren ?? 0) + (r.new_nosiren ?? 0);
    }
    await db.from("osm_import_state").upsert({ department_code: d, done_at: new Date().toISOString(), found: rows.length, added });
    out.push({ department: d, found: rows.length, added });
    await new Promise((r) => setTimeout(r, 5_000));
  }
  return out;
}
