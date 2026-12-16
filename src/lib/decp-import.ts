import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { logServerError } from "@/lib/errors";
import { isLikelyPerson, winnerKey, type AwardRow } from "@/lib/awards-core";
import { normalizeDepartment } from "@/lib/geo";
import { classifySector } from "@/lib/collect/classify";

/**
 * Marchés attribués publiés dans les « données essentielles de la commande publique » (DECP, open data
 * de l'État, data.economie.gouv.fr) : couvre Mégalis Bretagne, PLACE et les autres plateformes d'achat,
 * en plus des avis BOAMP. Les titulaires n'y figurent que par leur SIRET : le nom officiel est retrouvé
 * dans l'annuaire public des entreprises (recherche-entreprises.api.gouv.fr), puis gardé en cache.
 * Les entrepreneurs individuels (personnes) sont écartés, comme pour le BOAMP.
 */
const DECP_ENDPOINT = "https://data.economie.gouv.fr/api/explore/v2.1/catalog/datasets/decp-2022-marches-valides/records";
const SIRENE_ENDPOINT = "https://recherche-entreprises.api.gouv.fr/search";
const DAY = 86_400_000;
const ymd = (d: Date) => d.toISOString().slice(0, 10);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

type Fetcher = (url: string) => Promise<Response>;
type Db = ReturnType<typeof createAdminClient>;
type Rec = Record<string, unknown>;
type Siret = { siret: string; name: string | null; nature: string | null };

const str = (v: unknown) => (typeof v === "string" && v.trim() && v !== "CDL" ? v.trim() : null);
const isSiret = (v: string | null): v is string => !!v && /^\d{14}$/.test(v);

/** Département du lieu d'exécution (code département ou code postal). */
export function decpDepartment(code: unknown, type: unknown): string | null {
  const c = str(code);
  if (!c) return null;
  const t = String(type ?? "").toLowerCase();
  if (t.includes("postal")) return normalizeDepartment(/^97/.test(c) ? c.slice(0, 3) : c.slice(0, 2));
  if (t.includes("partement")) return normalizeDepartment(c);
  return null;
}

/** Type de marché déduit du code CPV (45… = travaux, 50… et plus = services, sinon fournitures). */
export function cpvMarketType(cpv: unknown): string | null {
  const n = Number(String(cpv ?? "").slice(0, 2));
  if (!Number.isFinite(n) || !n) return null;
  return n === 45 ? "TRAVAUX" : n >= 50 ? "SERVICES" : "FOURNITURES";
}

/** Ligne DECP → ligne awards, une fois les noms connus (null : rien de publiable). */
export function mapDecp(r: Rec, names: Map<string, Siret>): AwardRow | null {
  const id = str(r.id);
  const title = (str(r.objet) ?? "").replace(/\s+/g, " ").slice(0, 500);
  const date = str(r.datepublicationdonnees) ?? str(r.datenotification);
  if (!id || title.length < 5 || !date) return null;
  const winners: string[] = [];
  const keys: string[] = [];
  for (const i of [1, 2, 3]) {
    const siret = str(r[`titulaire_id_${i}`]);
    if (!isSiret(siret)) continue;
    const s = names.get(siret);
    // Entrepreneur individuel (catégorie juridique 1xxx) : une personne, jamais affichée
    if (!s?.name || (s.nature ?? "").startsWith("1") || isLikelyPerson(s.name)) continue;
    const key = winnerKey(s.name);
    if (!key || keys.includes(key)) continue;
    winners.push(s.name.slice(0, 160));
    keys.push(key);
  }
  if (!winners.length) return null;
  const buyer = str(r.acheteur_id);
  const source = (str(r.source) ?? "decp").toLowerCase().replace(/[^a-z0-9]+/g, "-");
  return {
    idweb: `decp-${source}-${id}`.slice(0, 120),
    title,
    buyer_name: isSiret(buyer) ? (names.get(buyer)?.name ?? null) : null,
    winners,
    winner_keys: keys,
    published_on: date.slice(0, 10),
    department_code: decpDepartment(r.lieuexecution_code, r.lieuexecution_typecode),
    sector_slug: classifySector([], title).sector,
    market_type: cpvMarketType(r.codecpv),
    url: `https://data.economie.gouv.fr/explore/dataset/decp-2022-marches-valides/table/?q=${encodeURIComponent(id)}`,
  };
}

async function fetchDay(day: string, fetcher: Fetcher): Promise<Rec[]> {
  const out: Rec[] = [];
  for (let offset = 0; offset < 9900; offset += 100) {
    const url = new URL(DECP_ENDPOINT);
    url.searchParams.set("where", `datepublicationdonnees=date'${day}'`);
    url.searchParams.set(
      "select",
      "id,objet,codecpv,titulaire_id_1,titulaire_id_2,titulaire_id_3,acheteur_id,datenotification,datepublicationdonnees,lieuexecution_code,lieuexecution_typecode,source",
    );
    url.searchParams.set("order_by", "id");
    url.searchParams.set("limit", "100");
    url.searchParams.set("offset", String(offset));
    const res = await fetcher(url.toString());
    if (!res.ok) throw new Error(`DECP ${res.status}`);
    const results = ((await res.json()) as { results?: Rec[] }).results ?? [];
    out.push(...results);
    if (results.length < 100) break;
  }
  return out;
}

/** Noms officiels des SIRET (cache decp_sirets, puis annuaire public pour les inconnus). Faux si le temps manque. */
async function resolveSirets(db: Db, sirets: string[], deadline: number, fetcher: Fetcher, names: Map<string, Siret>): Promise<boolean> {
  const todo = [...new Set(sirets)].filter((s) => !names.has(s));
  for (let i = 0; i < todo.length; i += 200) {
    const { data } = await db.from("decp_sirets").select("siret, name, nature").in("siret", todo.slice(i, i + 200));
    for (const d of data ?? []) names.set(d.siret, d);
  }
  for (const siret of todo.filter((s) => !names.has(s))) {
    if (Date.now() > deadline) return false;
    let found: Siret = { siret, name: null, nature: null };
    const res = await fetcher(`${SIRENE_ENDPOINT}?q=${siret}&page=1&per_page=1`);
    if (res.status === 429) {
      await sleep(2000);
      return false;
    }
    if (res.ok) {
      const r = ((await res.json()) as { results?: { siren?: string; nom_complet?: string; nom_raison_sociale?: string; nature_juridique?: string }[] }).results?.[0];
      if (r && r.siren === siret.slice(0, 9)) found = { siret, name: (r.nom_raison_sociale || r.nom_complet || "").trim() || null, nature: r.nature_juridique ?? null };
    }
    names.set(siret, found);
    await db.from("decp_sirets").upsert({ ...found, checked_at: new Date().toISOString() });
    await sleep(150); // annuaire public : 7 requêtes par seconde au plus
  }
  return true;
}

async function importDay(db: Db, day: string, deadline: number, fetcher: Fetcher): Promise<{ stored: number; complete: boolean }> {
  const recs = await fetchDay(day, fetcher);
  const sirets = recs.flatMap((r) => [1, 2, 3].map((i) => str(r[`titulaire_id_${i}`])).concat(str(r.acheteur_id))).filter(isSiret);
  const names = new Map<string, Siret>();
  const complete = await resolveSirets(db, sirets, deadline, fetcher, names);
  const rows = recs.map((r) => mapDecp(r, names)).filter((r): r is AwardRow => r !== null);
  for (let i = 0; i < rows.length; i += 500) {
    const { error } = await db.from("awards").upsert(rows.slice(i, i + 500), { onConflict: "idweb", ignoreDuplicates: true });
    if (error) throw error;
  }
  return { stored: rows.length, complete };
}

/**
 * Les 3 derniers jours de publication à chaque passage, puis le rattrapage des 12 derniers mois en remontant
 * le temps (curseur « decp.backfill »). Un jour dont tous les noms n'ont pas pu être retrouvés est repris au passage suivant.
 */
export async function importDecp(db: Db = createAdminClient(), { deadline = Date.now() + 90_000, fetcher = fetch as Fetcher, now = new Date() }: { deadline?: number; fetcher?: Fetcher; now?: Date } = {}) {
  let stored = 0;
  try {
    for (let i = 0; i < 3 && Date.now() < deadline; i++) stored += (await importDay(db, ymd(new Date(now.getTime() - i * DAY)), deadline, fetcher)).stored;
    const { data: setting } = await db.from("platform_settings").select("value").eq("key", "decp.backfill").maybeSingle();
    const v = (setting?.value ?? {}) as { next?: string; stop?: string };
    let next = v.next ? new Date(v.next) : new Date(now.getTime() - 3 * DAY);
    const stop = v.stop ? new Date(v.stop) : new Date(now.getTime() - 365 * DAY);
    while (next >= stop && Date.now() < deadline) {
      const r = await importDay(db, ymd(next), deadline, fetcher);
      stored += r.stored;
      if (!r.complete) break;
      next = new Date(next.getTime() - DAY);
      await db.from("platform_settings").upsert({ key: "decp.backfill", value: { next: ymd(next), stop: ymd(stop) } as never });
    }
    return { stored, backfill: next >= stop ? `jusqu'au ${ymd(next)}` : "terminé" };
  } catch (e) {
    logServerError("decp import", e);
    return { stored, error: true };
  }
}
