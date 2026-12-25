/**
 * Acheteurs prioritaires d'une campagne de visibilité : les entreprises qui ont une raison concrète d'acheter
 * ce que propose le client (codes NAF, « % » = tous les codes qui commencent ainsi). Choisis automatiquement
 * d'après le métier du client (secteurs de sa fiche, puis mots de sa présentation). Elles sont contactées en
 * premier, dans la zone choisie ; le reste de la zone vient ensuite.
 */
const OFFICES = ["69.10Z", "69.20Z", "70.22Z", "66.22Z", "82.11Z", "71.11Z", "86.21Z", "86.23Z", "64.19Z"]; // cabinets, bureaux, santé
const PROPERTY = ["68.32A", "68.31Z", "68.20%"]; // syndics, agences, bailleurs
const STAYS = ["55.20Z", "55.10Z", "55.30Z"]; // gîtes, hôtels, résidences et campings
const BUILDERS = ["41.20%", "41.10%"];
const INDUSTRY = ["10.%", "11.%", "20.%", "22.%", "23.%", "24.%", "25.%", "27.%", "28.%", "29.%", "30.%"];

const BY_SECTOR: Record<string, string[]> = {
  "nettoyage-proprete": [...PROPERTY, ...OFFICES, "55.10Z", "55.20Z", "41.20%"],
  "travaux-btp": [...PROPERTY, ...BUILDERS, "55.10Z"],
  "batiment-technique": [...PROPERTY, ...BUILDERS, "55.10Z", "86.10Z"],
  "espaces-verts": [...PROPERTY, "55.10Z", "55.30Z", "93.11Z", "87.10%", "41.20%", "86.10Z"],
  "transport-logistique": ["41.20%", "42.%", "43.99%", "46.73%", "46.69%", "46.90Z", "47.52%", "23.6%", "08.12Z", "16.10%"],
  "maintenance-industrielle": [...INDUSTRY, "35.11Z", "38.%"],
  "sous-traitance-industrielle": [...INDUSTRY, "33.%"],
  "fournitures-industrielles": [...INDUSTRY, "43.%", "33.%"],
  "electricite-automatisme": [...BUILDERS, ...PROPERTY, "55.10Z", "10.%", "25.%", "28.%"],
  "energie": [...PROPERTY, ...BUILDERS, "01.%", "10.%", "55.10Z"],
  "securite-surete": ["41.%", "42.%", "43.%", "68.32A", "55.10Z", "47.11%", "90.0%"],
  "ingenierie-etudes": [...INDUSTRY, "35.%", "41.%", "42.%"],
  "telecoms": ["42.22Z", "43.21%", "61.%", "68.32A", "41.20%"],
  "informatique": [...OFFICES, "47.%", "46.%", "62.%"],
  "cybersecurite": [...OFFICES, "62.%", "64.%"],
  "dechets-environnement": [...INDUSTRY, "41.%", "43.%", "55.10Z", "56.10%"],
  "restauration-alimentation": ["85.%", "86.10Z", "87.%", ...OFFICES],
  "communication-evenementiel": [...OFFICES, "47.%", "55.10Z", "56.10%"],
  "formation": [...OFFICES, "41.%", "43.%", "86.%"],
  "conseil": [...OFFICES, "41.%", "47.%"],
  "assurances-finance": [...OFFICES, "41.%", "43.%"],
  "services-aux-entreprises": [...OFFICES, ...PROPERTY],
};

/** Mots de la présentation du client qui précisent son métier quand ses secteurs sont trop larges. */
const BY_WORD: [RegExp, string][] = [
  [/nettoyage|propret[ée]|m[ée]nage|vitrerie/i, "nettoyage-proprete"],
  [/transport|livraison|logistique|fret/i, "transport-logistique"],
  [/s[ée]curit[ée]|gardiennage|surveillance|agent de s/i, "securite-surete"],
  [/espaces? verts?|paysag|jardin|[ée]lagage/i, "espaces-verts"],
  [/fibre|t[ée]l[ée]com|r[ée]seau/i, "telecoms"],
  [/[ée]lectric|automatism/i, "electricite-automatisme"],
  [/informatique|logiciel|d[ée]veloppement web|site internet/i, "informatique"],
  [/ma[çc]onnerie|plomberie|peinture|r[ée]novation|b[âa]timent|travaux/i, "travaux-btp"],
  [/industri|usinage|soudure|m[ée]tall/i, "sous-traitance-industrielle"],
];

const GENERIC = new Set(["services-aux-entreprises", "conseil"]);

export function priorityBuyers(sectors: string[] | null | undefined, text?: string | null): string[] {
  const own = (sectors ?? []).filter((s) => BY_SECTOR[s]);
  // Secteurs précis d'abord ; un secteur général (« services aux entreprises ») est précisé par la présentation
  let keys = own.filter((s) => !GENERIC.has(s));
  if (!keys.length && text) keys = BY_WORD.filter(([re]) => re.test(text)).map(([, s]) => s);
  if (!keys.length) keys = own;
  const out: string[] = [];
  for (const k of keys) for (const n of BY_SECTOR[k] ?? []) if (!out.includes(n)) out.push(n);
  // Le client fait le ménage de locations de courte durée : hôtels, gîtes et résidences passent en tête
  if (keys.includes("nettoyage-proprete") && text && /airbnb|courte dur[ée]e|g[îi]tes?\b|locations? saisonni/i.test(text)) out.unshift(...STAYS);
  return [...new Set(out)].slice(0, 16);
}
