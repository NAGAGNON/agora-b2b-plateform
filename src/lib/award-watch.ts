import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { BOAMP_ENDPOINT, TED_ENDPOINT } from "@/lib/collect/connectors";
import { tedId } from "@/lib/tender-brief";
import { offersLabel } from "@/lib/award-format";

type Db = ReturnType<typeof createAdminClient>;

export type Award = { idweb: string; titulaires: string[]; date: string | null; url: string; cancelled: boolean; sirens?: string[]; won?: boolean; offers?: number[]; source?: "ted"; /** Marché déjà attribué quand la candidature a été enregistrée */ late?: boolean };

/**
 * Nombre d'offres reçues par lot, lu dans l'avis de résultat (format européen eForms :
 * ReceivedSubmissionsStatistics, code « tenders », sinon « t-esubm » = offres déposées en ligne).
 */
export function offersReceived(donnees: unknown): number[] {
  let root: unknown = donnees;
  if (typeof root === "string") {
    try {
      root = JSON.parse(root);
    } catch {
      return [];
    }
  }
  const out: number[] = [];
  const read = (stats: unknown) => {
    const list = Array.isArray(stats) ? stats : [stats];
    const byCode = new Map<string, number>();
    for (const x of list) {
      if (!x || typeof x !== "object") continue;
      const code = (x as Record<string, unknown>)["efbc:StatisticsCode"];
      const name = typeof code === "object" && code ? String((code as Record<string, unknown>)["#text"] ?? "") : String(code ?? "");
      const n = Number((x as Record<string, unknown>)["efbc:StatisticsNumeric"]);
      if (name && Number.isFinite(n)) byCode.set(name, n);
    }
    const v = byCode.get("tenders") ?? byCode.get("t-esubm");
    if (v !== undefined) out.push(v);
  };
  const walk = (o: unknown, depth: number) => {
    if (!o || typeof o !== "object" || depth > 40) return;
    if (Array.isArray(o)) return o.forEach((x) => walk(x, depth + 1));
    for (const [k, v] of Object.entries(o)) {
      if (k === "efac:ReceivedSubmissionsStatistics") read(v);
      else walk(v, depth + 1);
    }
  };
  walk(root, 0);
  return out;
}

/** Nom d'entreprise comparable : minuscules, sans accents, sans forme juridique ni ponctuation. */
export function normalizeCompanyName(s: string): string {
  return s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9 ]+/g, " ")
    .replace(/\b(sas|sasu|sarl|eurl|sa|sci|snc|ei|eirl|scop|societe|ste|ets|etablissements|groupe)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** L'entreprise est-elle désignée titulaire ? SIREN cité dans l'avis (sûr), sinon nom identique. */
export function isWinner(award: Pick<Award, "titulaires" | "sirens">, company: { siren: string | null; name: string }): { won: boolean; sure: boolean } {
  const siren = (company.siren ?? "").replace(/\D/g, "");
  if (siren.length === 9 && (award.sirens ?? []).includes(siren)) return { won: true, sure: true };
  const mine = normalizeCompanyName(company.name);
  if (mine.length >= 3 && award.titulaires.some((t) => normalizeCompanyName(t) === mine)) return { won: true, sure: false };
  return { won: false, sure: false };
}

/**
 * SIREN cités dans un avis (JSON officiel du BOAMP) : « cbc:CompanyID » du format européen, écrit en texte
 * ou en objet, et « codeIdentificationNational » du format français.
 */
export function noticeSirens(raw: string): string[] {
  const re = /"(?:\w+:)?(?:CompanyID|codeIdentificationNational)"\s*:\s*(?:\{[^{}]*?"#text"\s*:\s*)?"([\d\s]{9,20})"/g;
  return [...new Set([...raw.matchAll(re)].map((m) => m[1].replace(/\s/g, "")).filter((x) => x.length === 9 || x.length === 14).map((x) => x.slice(0, 9)))];
}

const asList = (v: unknown): string[] => (Array.isArray(v) ? v.map(String) : v == null ? [] : [String(v)]).map((s) => s.trim()).filter(Boolean);

const PROCEDURE = /^[0-9a-f]{8}-[0-9a-f-]{27}$/i;

/**
 * Identifiant européen de la procédure de chaque avis (le même sur l'avis de départ et sur l'avis de
 * résultat, au BOAMP comme au Journal officiel européen). Clés : « boamp:26-1 », « ted:1-2026 ».
 */
export async function fetchProcedures(boamp: string[], ted: string[], fetcher: typeof fetch = fetch): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const ids = boamp.filter((x) => /^[\w-]{3,30}$/.test(x));
  const pubs = ted.filter((x) => /^\d{1,8}-\d{4}$/.test(x));
  if (ids.length) {
    const url = new URL(BOAMP_ENDPOINT);
    url.searchParams.set("where", `idweb in (${ids.map((x) => `"${x}"`).join(",")})`);
    url.searchParams.set("select", "idweb,contractfolderid");
    url.searchParams.set("limit", "100");
    const res = await fetcher(url, { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(20_000) });
    if (!res.ok) throw new Error(`BOAMP HTTP ${res.status}`);
    for (const r of ((await res.json()) as { results?: { idweb?: string; contractfolderid?: string | null }[] }).results ?? [])
      if (r.idweb && r.contractfolderid && PROCEDURE.test(r.contractfolderid)) out.set(`boamp:${r.idweb}`, r.contractfolderid);
  }
  if (pubs.length) {
    for (const n of await tedSearch(`publication-number IN (${pubs.join(" ")})`, ["publication-number", "procedure-identifier"], fetcher)) {
      const id = String(n["procedure-identifier"] ?? "");
      if (n["publication-number"] && PROCEDURE.test(id)) out.set(`ted:${n["publication-number"]}`, id);
    }
  }
  return out;
}

async function tedSearch(query: string, fields: string[], fetcher: typeof fetch): Promise<Record<string, unknown>[]> {
  const res = await fetcher(TED_ENDPOINT, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ query, fields, limit: 100, scope: "ALL" }),
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) throw new Error(`TED HTTP ${res.status}`);
  return ((await res.json()) as { notices?: Record<string, unknown>[] }).notices ?? [];
}

const strings = (v: unknown): string[] =>
  v == null ? [] : Array.isArray(v) ? v.flatMap(strings) : typeof v === "object" ? strings((v as Record<string, unknown>).fra ?? Object.values(v)[0]) : [String(v).trim()].filter(Boolean);

/** Avis de résultat publiés au Journal officiel de l'Union européenne (TED), par identifiant de procédure. */
export async function fetchTedAwards(procedures: string[], fetcher: typeof fetch = fetch): Promise<Map<string, Award>> {
  const out = new Map<string, Award>();
  const ids = [...new Set(procedures.filter((x) => PROCEDURE.test(x)))];
  if (!ids.length) return out;
  const fields = ["publication-number", "procedure-identifier", "publication-date", "winner-name", "winner-identifier", "winner-selection-status", "received-submissions-type-code", "received-submissions-type-val"];
  const notices = await tedSearch(`procedure-identifier IN (${ids.join(" ")}) AND form-type IN (result) SORT BY publication-date DESC`, fields, fetcher);
  for (const n of notices) {
    const proc = String(n["procedure-identifier"] ?? "");
    const pub = String(n["publication-number"] ?? "");
    const status = strings(n["winner-selection-status"]);
    const titulaires = [...new Set(strings(n["winner-name"]))];
    // « open-nw » partout : aucun lot n'est encore décidé, ce n'est pas un résultat
    const decided = titulaires.length > 0 || status.some((x) => x === "selec-w" || x === "clos-nw");
    if (!/^\d{1,8}-\d{4}$/.test(pub) || !decided || out.has(proc)) continue;
    const codes = strings(n["received-submissions-type-code"]);
    const vals = strings(n["received-submissions-type-val"]).map(Number);
    out.set(proc, {
      idweb: pub,
      titulaires: titulaires.slice(0, 5),
      date: strings(n["publication-date"])[0]?.slice(0, 10) ?? null,
      url: `https://ted.europa.eu/fr/notice/-/detail/${pub}`,
      cancelled: titulaires.length === 0 && status.length > 0 && status.every((x) => x === "clos-nw"),
      sirens: [...new Set(strings(n["winner-identifier"]).map((x) => x.replace(/\D/g, "")).filter((x) => x.length === 14 || x.length === 9).map((x) => x.slice(0, 9)))],
      offers: codes.length === vals.length ? vals.filter((v, i) => codes[i] === "tenders" && Number.isFinite(v)) : [],
      source: "ted",
    });
  }
  return out;
}

/**
 * Avis BOAMP de résultat (ou d'annulation), par avis de départ ; retrouvés par le lien écrit dans l'avis
 * de résultat, sinon par l'identifiant de procédure (`procedures`), alors rangés sous cet identifiant.
 */
export async function fetchBoampAwards(idwebs: string[], fetcher: typeof fetch = fetch, procedures: string[] = []): Promise<Map<string, Award>> {
  const out = new Map<string, Award>();
  const ids = idwebs.filter((x) => /^[\w-]{3,30}$/.test(x));
  const procs = [...new Set(procedures.filter((x) => PROCEDURE.test(x)))];
  if (!ids.length && !procs.length) return out;
  const quoted = (xs: string[]) => xs.map((x) => `"${x}"`).join(",");
  const links = [ids.length ? `annonce_lie in (${quoted(ids)})` : "", procs.length ? `contractfolderid in (${quoted(procs)})` : ""].filter(Boolean);
  const url = new URL(BOAMP_ENDPOINT);
  url.searchParams.set("where", `${links.length > 1 ? `(${links.join(" or ")})` : links[0]} and nature in ("ATTRIBUTION","ANNULATION")`);
  url.searchParams.set("select", "idweb,annonce_lie,contractfolderid,titulaire,nature,dateparution,url_avis,donnees");
  url.searchParams.set("order_by", "dateparution desc");
  url.searchParams.set("limit", "100");
  const res = await fetcher(url, { headers: { Accept: "application/json" } });
  if (!res.ok) throw new Error(`BOAMP HTTP ${res.status}`);
  const data = (await res.json()) as { results?: Record<string, unknown>[] };
  for (const r of data.results ?? []) {
    const idweb = String(r.idweb ?? "");
    const url_avis = String(r.url_avis ?? `https://www.boamp.fr/pages/avis/?q=idweb:${encodeURIComponent(idweb)}`);
    // SIRET des organisations citées dans l'avis (acheteur et titulaires) : les 9 premiers chiffres = SIREN
    const raw = typeof r.donnees === "string" ? r.donnees : JSON.stringify(r.donnees ?? "");
    const sirens = noticeSirens(raw);
    for (const linked of [...asList(r.annonce_lie).filter((x) => ids.includes(x)), ...asList(r.contractfolderid).filter((x) => procs.includes(x))]) {
      if (out.has(linked)) continue;
      out.set(linked, {
        idweb,
        titulaires: [...new Set(asList(r.titulaire))].slice(0, 5),
        date: r.dateparution ? String(r.dateparution).slice(0, 10) : null,
        url: url_avis.startsWith("https://") ? url_avis : `https://www.boamp.fr/pages/avis/?q=idweb:${encodeURIComponent(idweb)}`,
        cancelled: String(r.nature) === "ANNULATION",
        sirens,
        offers: offersReceived(r.donnees),
      });
    }
  }
  return out;
}

/**
 * Après le dépôt : recherche, une fois par jour, l'avis de résultat publié au BOAMP ou au Journal officiel
 * européen (TED) pour chaque candidature envoyée. Trouvé : enregistré sur la candidature (fiche, journal) et notification sur le
 * site et e-mail aux membres de l'entreprise. Si l'avis cite le SIREN de l'entreprise, elle est prévenue
 * qu'elle a gagné et la candidature passe à « Gagné ».
 */
export async function processAwardWatch(db: Db = createAdminClient(), { limit = 80, fetcher = fetch as typeof fetch } = {}) {
  const since = new Date(Date.now() - 20 * 3_600_000).toISOString();
  const { data: items, error } = await db
    .from("pipeline_items")
    .select("id, company_id, opportunity_id, submitted_at, award_checked_at, opportunity:opportunities!inner(title)")
    .in("stage", ["RESPONSE_SENT", "DISCUSSION", "NEGOTIATION"])
    .is("award", null)
    .or(`award_checked_at.is.null,award_checked_at.lt.${since}`)
    .order("award_checked_at", { ascending: true, nullsFirst: true })
    .limit(limit);
  if (error) throw error;
  if (!items?.length) return { checked: 0, found: 0 };
  const { data: sources } = await db
    .from("opportunity_sources")
    .select("opportunity_id, external_id, original_url, source_published_at, external_source:external_sources!inner(code)")
    .in("opportunity_id", items.map((i) => i.opportunity_id));
  const idwebByOpp = new Map<string, string>();
  const tedByOpp = new Map<string, string>();
  const publishedByOpp = new Map<string, string>();
  for (const s of sources ?? []) {
    const src = (Array.isArray(s.external_source) ? s.external_source[0] : s.external_source) as { code: string } | null;
    const pub = tedId(s.original_url);
    if (src?.code === "boamp" && s.external_id) idwebByOpp.set(s.opportunity_id, s.external_id);
    else if (pub) tedByOpp.set(s.opportunity_id, pub);
    else continue;
    const day = s.source_published_at?.slice(0, 10);
    if (day && (!publishedByOpp.has(s.opportunity_id) || day < publishedByOpp.get(s.opportunity_id)!)) publishedByOpp.set(s.opportunity_id, day);
  }
  const boampIds = [...new Set(idwebByOpp.values())];
  // Le BOAMP et TED sont indépendants : la panne de l'un ne bloque pas la recherche dans l'autre
  const safe = <T>(p: Promise<Map<string, T>>) => p.catch(() => new Map<string, T>());
  const procedures = await safe(fetchProcedures(boampIds, [...new Set(tedByOpp.values())], fetcher));
  const procs = [...new Set(procedures.values())];
  const [awards, tedAwards] = await Promise.all([fetchBoampAwards(boampIds, fetcher, procs), safe(fetchTedAwards(procs, fetcher))]);
  const findAward = (opportunityId: string): Award | undefined => {
    const idweb = idwebByOpp.get(opportunityId);
    const ted = tedByOpp.get(opportunityId);
    const proc = (idweb && procedures.get(`boamp:${idweb}`)) || (ted && procedures.get(`ted:${ted}`)) || null;
    const since = publishedByOpp.get(opportunityId) ?? "";
    // Un résultat plus ancien que l'annonce concerne une étape précédente de la procédure
    return [idweb ? awards.get(idweb) : undefined, proc ? awards.get(proc) : undefined, proc ? tedAwards.get(proc) : undefined].find((a) => a && (!a.date || a.date >= since));
  };

  const { data: companies } = await db.from("companies").select("id, name, siren").in("id", [...new Set(items.map((i) => i.company_id))]);
  const companyById = new Map((companies ?? []).map((c) => [c.id, c]));

  let found = 0;
  const now = new Date().toISOString();
  for (const i of items) {
    const award = findAward(i.opportunity_id);
    if (!award) {
      await db.from("pipeline_items").update({ award_checked_at: now }).eq("id", i.id);
      continue;
    }
    const company = companyById.get(i.company_id);
    const verdict = company && !award.cancelled ? isWinner(award, company) : { won: false, sure: false };
    // Marché déjà attribué au moment du dépôt déclaré : affiché sur la fiche, sans e-mail ni notification
    const late = Boolean(award.date && i.submitted_at && award.date <= i.submitted_at) && !verdict.won;
    const stored: Award = { ...award, won: verdict.won, ...(late ? { late } : {}) };
    const { data: saved } = await db.from("pipeline_items").update({ award: stored, award_checked_at: now }).eq("id", i.id).is("award", null).select("id");
    if (!saved?.length) continue;
    found++;
    const o = (Array.isArray(i.opportunity) ? i.opportunity[0] : i.opportunity) as { title: string };
    const who = award.titulaires.join(", ");
    const day = award.date ? award.date.split("-").reverse().join("/") : null;
    const at = award.source === "ted" ? "au Journal officiel européen" : "au BOAMP";
    const competition = award.cancelled ? null : offersLabel(award.offers);
    // SIREN de l'entreprise cité comme titulaire : marché gagné, la candidature passe à « Gagné »
    if (verdict.won && verdict.sure) {
      await db.from("pipeline_items").update({ stage: "WON" }).eq("id", i.id);
    }
    const title = award.cancelled
      ? `Consultation annulée : ${o.title}`
      : verdict.won
        ? verdict.sure
          ? `Bonne nouvelle : vous avez remporté « ${o.title} »`
          : `Bonne nouvelle : votre entreprise semble avoir remporté « ${o.title} »`
        : `Résultat publié : ${o.title}`;
    const body = award.cancelled
      ? `L'acheteur a publié un avis d'annulation pour « ${o.title} »${day ? ` le ${day}` : ""}. Le lien vers l'avis officiel est sur votre fiche de candidature.`
      : verdict.won && verdict.sure
        ? `L'avis de résultat publié ${at}${day ? ` le ${day}` : ""} désigne votre entreprise${who ? ` (${who})` : ""} comme titulaire du marché « ${o.title} ». Félicitations ! Pensez à l'ajouter à vos références : il comptera pour les prochains.`
        : verdict.won
          ? `L'avis de résultat publié ${at}${day ? ` le ${day}` : ""} désigne « ${who} » comme titulaire du marché « ${o.title} ». C'est votre entreprise ? Félicitations ! Confirmez-le en un clic sur votre fiche de candidature.`
        : `L'avis de résultat de « ${o.title} » est publié ${at}${day ? ` le ${day}` : ""}${who ? ` : marché attribué à ${who}` : ""}. Si ce n'est pas votre entreprise, vous pouvez demander à l'acheteur les motifs du choix : le modèle de lettre est prêt sur votre fiche de candidature.`;
    const fullBody = competition ? `${body} Concurrence : ${competition} par l'acheteur.` : body;
    await db.from("application_journal").insert({
      company_id: i.company_id,
      opportunity_id: i.opportunity_id,
      user_id: null,
      kind: verdict.won && verdict.sure ? "WON" : "NOTE",
      body: `Avis officiel publié${day ? ` le ${day}` : ""} : ${award.cancelled ? "consultation annulée" : verdict.won ? `marché remporté${who ? ` (${who})` : ""}` : who ? `attribué à ${who}` : "résultat publié"}${competition ? ` (${competition})` : ""}.`,
    });
    if (late) continue;
    // Notification sur le site et e-mail (validé par le fondateur le 20/11)
    await db.rpc("notify_company", {
      p_company_id: i.company_id,
      p_type: "application_result",
      p_title: title.slice(0, 200),
      p_body: fullBody.slice(0, 1000),
      p_link: `/dashboard/candidatures/${i.opportunity_id}`,
      p_send_email: true,
    });
  }
  return { checked: items.length, found };
}
