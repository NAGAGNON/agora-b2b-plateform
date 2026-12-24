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

export type OsmRow = { n: string; e: string; s: string | null; pc: string | null; c: string | null; d: string | null; w: string | null; p: string | null; sec: string | null; h: string | null };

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
  // Pressings et laveries : ils lavent du linge, ils ne sont ni clients ni partenaires d'une entreprise de propreté
  "craft=cleaning": "nettoyage-proprete",
  "shop=doityourself": "fournitures-industrielles", "shop=hardware": "fournitures-industrielles", "shop=trade": "fournitures-industrielles",
  "craft=locksmith": "securite-surete", "office=security": "securite-surete",
};
export function osmSector(tags: Record<string, string>): string | null {
  if (tags.industrial) return "sous-traitance-industrielle";
  for (const k of CATEGORY_KEYS) if (tags[k]) return SECTOR_BY_TAG[`${k}=${tags[k]}`] ?? null;
  return null;
}

/**
 * Code d'activité (NAF) équivalent à la catégorie OpenStreetMap, quand la correspondance est nette. Sert
 * uniquement à choisir les bonnes entreprises ; jamais présenté comme le code officiel (celui du registre prime).
 */
const NAF_BY_TAG: Record<string, string> = {
  "office=estate_agent": "68.31Z", "shop=estate_agent": "68.31Z", "office=property_management": "68.32A", "office=lawyer": "69.10Z", "office=notary": "69.10Z",
  "office=accountant": "69.20Z", "office=tax_advisor": "69.20Z", "office=insurance": "66.22Z", "office=consulting": "70.22Z",
  "office=architect": "71.11Z", "office=engineer": "71.12B", "office=surveyor": "71.12A", "office=geodesist": "71.12A", "office=it": "62.02A",
  "office=coworking": "82.11Z", "amenity=coworking_space": "82.11Z", "office=employment_agency": "78.20Z", "office=advertising_agency": "73.11Z", "office=graphic_design": "74.10Z",
  "office=logistics": "52.29B", "office=moving_company": "49.42Z",
  "tourism=hotel": "55.10Z", "tourism=motel": "55.10Z", "tourism=guest_house": "55.20Z", "tourism=apartment": "55.20Z", "tourism=chalet": "55.20Z", "tourism=hostel": "55.20Z", "tourism=camp_site": "55.30Z", "tourism=caravan_site": "55.30Z",
  "amenity=restaurant": "56.10A", "amenity=fast_food": "56.10C", "amenity=cafe": "56.30Z", "amenity=bar": "56.30Z", "amenity=pub": "56.30Z", "amenity=cinema": "59.14Z",
  "shop=bakery": "10.71C", "shop=pastry": "10.71D", "shop=butcher": "47.22Z", "shop=supermarket": "47.11D", "shop=convenience": "47.11B", "shop=wine": "47.25Z", "shop=alcohol": "47.25Z", "shop=greengrocer": "47.21Z",
  "shop=clothes": "47.71Z", "shop=shoes": "47.72A", "shop=optician": "47.78A", "shop=florist": "47.76Z", "shop=furniture": "47.59A", "shop=kitchen": "47.59A", "shop=doityourself": "47.52B", "shop=hardware": "47.52A",
  "shop=electronics": "47.43Z", "shop=computer": "47.41Z", "shop=sports": "47.64Z", "shop=books": "47.61Z", "shop=jewelry": "47.77Z", "shop=garden_centre": "47.76Z", "shop=trade": "46.73A", "shop=car": "45.11Z", "shop=car_repair": "45.20A",
  "shop=hairdresser": "96.02A", "shop=beauty": "96.02B", "shop=laundry": "96.01B", "shop=dry_cleaning": "96.01B", "shop=travel_agency": "79.11Z", "shop=copyshop": "18.12Z",
  "craft=electrician": "43.21A", "craft=plumber": "43.22A", "craft=hvac": "43.22B", "craft=heating_engineer": "43.22B", "craft=carpenter": "43.32A", "craft=joiner": "43.32A", "craft=roofer": "43.91B", "craft=painter": "43.34Z",
  "craft=tiler": "43.33Z", "craft=stonemason": "43.99C", "craft=builder": "43.99C", "craft=plasterer": "43.31Z", "craft=metal_construction": "43.32B", "craft=gardener": "81.30Z",
  "craft=brewery": "11.05Z", "craft=winery": "11.02B", "craft=caterer": "56.21Z", "craft=photographer": "74.20Z", "craft=printer": "18.12Z",
};

export function osmNaf(tags: Record<string, string>): string | null {
  for (const k of CATEGORY_KEYS) {
    const hit = tags[k] ? NAF_BY_TAG[`${k}=${tags[k]}`] : undefined;
    if (hit) return hit;
  }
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
      h: osmNaf(t),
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
