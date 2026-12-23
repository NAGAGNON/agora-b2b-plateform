/**
 * Ce que demande l'acheteur, lu directement dans l'avis officiel (BOAMP ou Journal officiel européen) :
 * description, lots, durée, montant, nombre de critères de notation. Aucune rédaction automatique :
 * uniquement ce que l'acheteur a écrit. Les coordonnées et adresses de sites sont retirées (réservées aux membres).
 */
export type NoticeFacts = {
  description: string | null;
  lots: string[];
  lotsCount: number;
  months: number | null;
  amount: number | null;
  criteria: { label: string; weight: number | null }[];
  visit: boolean;
};

type Obj = Record<string, unknown>;
const list = (v: unknown): unknown[] => (v == null || v === "" ? [] : Array.isArray(v) ? v : [v]);
const obj = (v: unknown): Obj => (v && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : {});
/** Texte d'un champ : chaîne, objet { "#text" }, ou liste (français de préférence). */
function text(v: unknown): string {
  if (v == null) return "";
  if (typeof v === "string" || typeof v === "number") return String(v);
  if (Array.isArray(v)) {
    const fr = v.find((x) => String(obj(x)["@languageID"] ?? "").toUpperCase() === "FRA");
    return text(fr ?? v[0]);
  }
  return text(obj(v)["#text"]);
}
const at = (v: unknown, ...path: string[]): unknown => path.reduce<unknown>((o, k) => (Array.isArray(o) ? obj(o[0])[k] : obj(o)[k]), v);
const num = (v: unknown): number | null => {
  const n = Number(text(v).replace(/[\s ]/g, "").replace(",", "."));
  return Number.isFinite(n) && n > 0 ? n : null;
};

/** Texte public : sans adresse e-mail, site ni téléphone, espaces normalisés. */
export function publicText(s: string): string {
  return s
    .replace(/\r/g, "")
    .replace(/<[^>]{1,80}>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&(?:nbsp|#160);/g, " ")
    .replace(/&(?:quot|#34);/g, '"')
    .replace(/&(?:apos|#39);/g, "'")
    // Phrase qui ne sert qu'à renvoyer vers un site ou une adresse : retirée en entier
    .split(/(?<=[.!?])\s+|\n+/)
    .filter((x) => !/https?:\/\/|www\.|[\w.+-]+@[\w-]+\.\w/i.test(x))
    .map((x) => x.replace(/(?:\+33|\b0)\s?[1-9](?:[\s.-]?\d{2}){4}\b/g, "").replace(/(?:t[ée]l(?:[ée]phone)?|fax|courriel|e-?mail)\.?\s*:?\s*$/i, "").replace(/[ \t ]+/g, " ").trim())
    .filter(Boolean)
    .join("\n")
    .trim();
}

/** Intitulé en capitales (fréquent au BOAMP) : écrit normalement. */
export function calmCase(s: string): string {
  const letters = s.replace(/[^\p{L}]/gu, "");
  if (letters.length < 8 || letters !== letters.toUpperCase()) return s;
  return s.charAt(0) + s.slice(1).toLowerCase();
}

const same = (a: string, b: string) => a.toLowerCase().replace(/[^\p{L}\d]/gu, "") === b.toLowerCase().replace(/[^\p{L}\d]/gu, "");
const EMPTY_CRITERION = /r[èe]glement|\bRC\b|\bCCTP\b|documents? de la consultation|cahier des charges|[ée]nonc[ée]s|voir\b/i;

function build(raw: { description: string; title: string; lots: string[]; lotsCount: number; months: (number | null)[]; amount: number | null; criteria: { label: string; weight: number | null }[]; visit: boolean }): NoticeFacts {
  const seen = new Set<string>();
  const lots = raw.lots
    .map((x) => calmCase(publicText(x).replace(/\s*\n\s*/g, " ").replace(/^lot\s*(?:n°|no|num[ée]ro)?\s*0*\d+\s*[:.–-]*\s*/i, "").replace(/^[\s:.–-]+/, "")).slice(0, 160))
    .filter((x) => x.length > 2 && !same(x, raw.title) && !seen.has(x.toLowerCase()) && seen.add(x.toLowerCase()));
  const description = publicText(raw.description);
  const months = raw.months.filter((m): m is number => m !== null && m > 0 && m <= 600);
  const crit = new Map<string, number | null>();
  for (const c of raw.criteria) {
    const label = calmCase(publicText(c.label).replace(/\s*\n\s*/g, " ").trim()).slice(0, 90);
    if (label.length < 3 || EMPTY_CRITERION.test(label) || crit.has(label.toLowerCase())) continue;
    crit.set(label.toLowerCase(), c.weight !== null && c.weight > 0 && c.weight <= 100 ? c.weight : null);
  }
  return {
    description: description.length >= 40 && !same(description, raw.title) ? description.slice(0, 2500) : null,
    lots: lots.slice(0, 40),
    lotsCount: raw.lotsCount,
    months: months.length ? Math.round(Math.max(...months)) : null,
    amount: raw.amount !== null && raw.amount >= 500 ? Math.round(raw.amount) : null,
    criteria: [...crit].slice(0, 8).map(([label, weight]) => ({ label: label.charAt(0).toUpperCase() + label.slice(1), weight })),
    visit: raw.visit,
  };
}

const perMonth = (value: number | null, unit: string): number | null => (value === null ? null : /YEAR|ANN/i.test(unit) ? value * 12 : /DAY/i.test(unit) ? value / 30.4 : /WEEK/i.test(unit) ? value / 4.35 : value);

/** Critères écrits en texte libre : « Valeur technique 50.0 % », « 2- Prix des travaux : 40 % ». */
export function textCriteria(s: string): { label: string; weight: number | null }[] {
  const out: { label: string; weight: number | null }[] = [];
  for (const line of s.replace(/\r/g, "").split(/\n|;/)) {
    const m = /^\s*(?:\(?\d{1,2}\s*[-–.):]\s*|[-•*]\s*)?(\p{L}[^%\d:]{2,80}?)\s*[:\t ]*\(?\s*(\d{1,3}(?:[.,]\d+)?)\s*(?:%|points?|pts)/iu.exec(line);
    if (m) out.push({ label: m[1].replace(/[\s:(–-]+$/, ""), weight: Number(m[2].replace(",", ".")) });
  }
  return out;
}

/** Avis BOAMP (`donnees`, JSON officiel) : formats européen (eForms), national (FNSimple), MAPA et concession (DSP). */
export function boampFacts(donnees: unknown): NoticeFacts | null {
  let root: Obj;
  try {
    root = obj(typeof donnees === "string" ? JSON.parse(donnees) : donnees);
  } catch {
    return null;
  }
  if (root.EFORMS) {
    const n = obj(Object.values(obj(root.EFORMS))[0]);
    const project = obj(n["cac:ProcurementProject"]);
    const lots = list(n["cac:ProcurementProjectLot"]).map(obj);
    const title = text(project["cbc:Name"]);
    const period = (p: unknown) => perMonth(num(at(p, "cac:PlannedPeriod", "cbc:DurationMeasure")), String(obj(at(p, "cac:PlannedPeriod", "cbc:DurationMeasure"))["@unitCode"] ?? "MONTH"));
    const lotProjects = lots.map((l) => obj(l["cac:ProcurementProject"]));
    const amounts = lotProjects.map((p) => num(at(p, "cac:RequestedTenderTotal", "cbc:EstimatedOverallContractAmount")));
    const global = num(at(project, "cac:RequestedTenderTotal", "cbc:EstimatedOverallContractAmount"));
    const criteria = lots.flatMap((l) =>
      list(at(l, "cac:TenderingTerms", "cac:AwardingTerms", "cac:AwardingCriterion"))
        .flatMap((c) => list(obj(c)["cac:SubordinateAwardingCriterion"]))
        .map((c) => {
          const params = list(at(c, "ext:UBLExtensions", "ext:UBLExtension", "ext:ExtensionContent", "efext:EformsExtension", "efac:AwardCriterionParameter"));
          const w = params.map((p) => num(obj(p)["efbc:ParameterNumeric"])).find((x) => x !== null) ?? null;
          const name = text(obj(c)["cbc:Name"]) || text(obj(c)["cbc:Description"]);
          const type = text(obj(c)["cbc:AwardingCriterionTypeCode"]);
          return { label: name || (type === "price" || type === "cost" ? "Prix" : ""), weight: w };
        }),
    );
    const lotDescriptions = lotProjects.map((p) => text(p["cbc:Description"]));
    const own = text(project["cbc:Description"]);
    return build({
      title,
      description: publicText(own).length >= 60 ? own : (lotDescriptions.find((d) => d.length > own.length) ?? own),
      lots: lots.length > 1 ? lotProjects.map((p) => text(p["cbc:Name"])) : [],
      lotsCount: lots.length,
      months: [period(project), ...lotProjects.map(period)],
      amount: global ?? (amounts.length && amounts.every((a) => a !== null) ? amounts.reduce<number>((s, a) => s + (a ?? 0), 0) : null),
      criteria,
      visit: false,
    });
  }
  if (root.FNSimple) {
    const init = at(root, "FNSimple", "initial");
    const m = obj(at(init, "natureMarche"));
    const lots = list(at(init, "lots", "lot")).map(obj);
    const amounts = lots.map((l) => num(at(l, "estimationValeur", "valeur")));
    const own = text(m.description);
    return build({
      title: text(m.intitule),
      description: own,
      lots: lots.length > 1 ? lots.map((l) => text(l.description).split("\n")[0]) : [],
      lotsCount: Math.max(lots.length, 1),
      months: [num(m.dureeMois)],
      amount: num(at(m, "valeurEstimee", "valeur")) ?? (amounts.length && amounts.every((a) => a !== null) ? amounts.reduce<number>((s, a) => s + (a ?? 0), 0) : null),
      criteria: textCriteria(text(at(init, "procedure", "criteresAttrib"))),
      visit: Boolean(text(at(init, "informComplementaire", "oui", "visiteDetail"))),
    });
  }
  if (root.MAPA) {
    const init = at(root, "MAPA", "initial");
    const lots = list(at(init, "lots", "lot")).map(obj);
    const objet = text(at(init, "description", "objet"));
    return build({
      title: objet,
      description: [text(at(init, "caracteristiques", "principales")), text(at(init, "caracteristiques", "quantites"))].filter(Boolean).join("\n"),
      lots: lots.length > 1 ? lots.map((l) => (text(l.intitule) || text(l.description)).split("\n")[0]) : [],
      lotsCount: Math.max(lots.length, 1),
      months: [num(at(init, "duree", "nbMois"))],
      amount: null,
      criteria: list(at(init, "criteres", "criterePondere")).map((c) => ({ label: text(obj(c).critere), weight: num(obj(c).criterePCT) })),
      visit: false,
    });
  }
  if (root.DSP) {
    const m = obj(at(root, "DSP", "initial", "descriptionMarche"));
    const lots = list(at(m, "lots", "lot")).map(obj);
    return build({
      title: text(m.titreMarche),
      description: text(m.description),
      lots: lots.length > 1 ? lots.map((l) => text(l.intituleLot)) : [],
      lotsCount: Math.max(lots.length, 1),
      months: lots.map((l) => num(at(l, "dureeLot", "nbMois"))),
      amount: num(at(m, "estimationValeurTotal", "valeur")),
      criteria: [],
      visit: false,
    });
  }
  return null;
}

export const TED_FACT_FIELDS = [
  "publication-number", "notice-title", "description-proc", "title-lot", "description-lot", "estimated-value-lot", "estimated-value-proc",
  "duration-period-value-lot", "duration-period-unit-lot", "award-criterion-description-lot", "award-criterion-name-lot", "award-criterion-number-lot",
];

/** Avis du Journal officiel européen (API de recherche TED), texte français uniquement. */
export function tedFacts(n: Obj): NoticeFacts {
  const fr = (v: unknown): string[] => list(obj(v).fra ?? obj(v).FRA).map(text).filter(Boolean);
  const lots = fr(n["title-lot"]);
  const names = fr(n["award-criterion-name-lot"]);
  const descriptions = fr(n["award-criterion-description-lot"]);
  const labels = names.length ? names : descriptions;
  const weights = list(n["award-criterion-number-lot"]).map(num);
  const units = list(n["duration-period-unit-lot"]).map(text);
  const own = fr(n["description-proc"])[0] ?? "";
  const lotDescription = fr(n["description-lot"])[0] ?? "";
  const amounts = list(n["estimated-value-lot"]).map(num);
  return build({
    title: lots.length === 1 ? lots[0] : "",
    description: publicText(own).length >= 60 ? own : lotDescription.length > own.length ? lotDescription : own,
    lots: lots.length > 1 ? lots : [],
    lotsCount: Math.max(lots.length, 1),
    months: list(n["duration-period-value-lot"]).map((v, i) => perMonth(num(v), units[i] ?? "MONTH")),
    amount: num(n["estimated-value-proc"]) ?? (lots.length && amounts.length === lots.length ? amounts.reduce<number>((s, a) => s + (a ?? 0), 0) : null),
    criteria: labels.map((label, i) => ({ label, weight: weights.length === labels.length ? weights[i] : null })),
    visit: false,
  });
}
