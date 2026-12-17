import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { DEPARTMENT_NAMES } from "@/lib/departments";
import { departmentFromPostcode } from "@/lib/geo";

/**
 * Adresses e-mail publiées par les entreprises elles-mêmes sur OpenStreetMap (données ouvertes, ODbL),
 * récupérées département par département via l'API Overpass. Écarte les organismes publics
 * (mairies, écoles, santé, associations…). Ne remplace jamais une adresse existante.
 */
type Db = ReturnType<typeof createAdminClient>;
const ENDPOINTS = [
  "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
  "https://overpass-api.de/api/interpreter",
  "https://overpass.private.coffee/api/interpreter",
];
const REFRESH_DAYS = 30;
const EMAIL = /^[\w.+-]+@[\w-]+(\.[\w-]+)+$/;
const PUBLIC_AMENITY = new Set(["townhall", "school", "fire_station", "police", "library", "kindergarten", "college", "university", "place_of_worship", "hospital", "clinic", "doctors", "dentist", "pharmacy", "social_facility", "post_office", "community_centre", "courthouse", "prison", "grave_yard", "public_building", "childcare", "social_centre", "arts_centre", "music_school", "language_school", "driving_school", "nursing_home", "veterinary", "bank", "atm", "embassy", "shelter", "toilets", "recycling", "waste_disposal", "parking", "bus_station", "ferry_terminal"]);
const PUBLIC_OFFICE = new Set(["government", "association", "religion", "ngo", "political_party", "diplomatic", "educational_institution", "charity", "union", "foundation"]);
const PUBLIC_EMAIL = /(mairie|commune|ville-|cc-|agglo|departement|region|ecole|college|lycee|\.gouv\.fr|ac-[a-z]+\.fr|paroisse|diocese|asso)/i;
const CATEGORY_KEYS = ["craft", "office", "shop", "amenity", "tourism", "industrial", "healthcare"];

export type OsmRow = { n: string; e: string; s: string | null; pc: string | null; c: string | null; d: string | null; w: string | null; p: string | null };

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
    });
  }
  return rows;
}

async function overpass(department: string, deadline: number): Promise<{ tags?: Record<string, string> }[] | null> {
  const q = `[out:json][timeout:90];area["boundary"="administrative"]["admin_level"="6"]["ref:INSEE"="${department}"]->.a;(nwr["email"](area.a);nwr["contact:email"](area.a););out tags;`;
  for (const url of ENDPOINTS) {
    const left = deadline - Date.now();
    if (left < 20_000) return null;
    try {
      const res = await fetch(url, { method: "POST", body: new URLSearchParams({ data: q }), signal: AbortSignal.timeout(Math.min(left, 110_000)) });
      if (!res.ok || !(res.headers.get("content-type") ?? "").includes("json")) continue;
      const j = (await res.json()) as { elements?: { tags?: Record<string, string> }[] };
      if (Array.isArray(j.elements)) return j.elements;
    } catch {
      /* point d'accès suivant */
    }
  }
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
  }
  return out;
}
