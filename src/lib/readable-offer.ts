import { decodeEntities } from "@/lib/html-entities";
import { prettyName } from "@/lib/outreach/names";
import { ACCENTED, ACRONYM_WORDS, PROPER_NOUNS } from "@/lib/title-words";

/**
 * Titres et acheteurs des avis officiels, souvent publiés tout en capitales et sans accents : rendus lisibles
 * à l'affichage. Le texte enregistré ne change pas ; sigles, références, lieux et personnes connus sont gardés.
 */
const plain = (w: string) => w.normalize("NFD").replace(/\p{M}/gu, "").replace(/œ/g, "oe").toLowerCase();
const ACCENTS = new Map(ACCENTED.map((w) => [plain(w), w]));
const PROPER = new Map(PROPER_NOUNS.map((w) => [plain(w), w]));
const ACRONYMS = new Set(ACRONYM_WORDS);
/** Mots courts courants : les autres groupes de deux ou trois lettres en capitales sont des codes (« FO », « TLS »). */
const SHORT = new Set(
  ("a ai an ans air art box kit sas spa au aux bac bar bas bio blé bus but car cas ce ces cet clé col cou cru de des dit dix don dos du duo eau en est et été eux fer feu fil fin fut gaz gel goût haï hui huit il ils jeu jet jus la lac le les lit lot loi lui lys ma mal mer mes mis mur ne nef " +
    "net ni nom non nos nu nul oie on or ou oui par pas peu pin plu pop pot pour pré pur que qui rez rue sa sac sel ses set sec si six ski soi sol son sud sur ta tel ton top tri tu un une us usé val vélo ver via vie vin vis voie vol vos vue zoo est")
    .split(" ")
    .map(plain),
);
/** Mots courants des noms d'acheteurs : pas des noms propres quand ils reviennent dans le titre. */
const COMMON = new Set(
  ("administration agence agglomération aménagement association bureau centrale centre chambre collectivité collège commande commune communauté communautés comité communal communale conseil département départemental départementale " +
    "direction domaine eau eaux école écoles énergie environnement établissement état étude études européenne fédération fondation forêt gestion grand grande groupe groupement habitat hospitalier hospitalière hôpital hôpitaux immobilière intercommunal intercommunale " +
    "locale logement lycée mairie maison métropole ministère mixte municipal municipale national nationale nord office ouest patrimoine pays pôle port préfecture public publique publics région régional régionale réseau réseaux santé sécurité service services société sud syndicat " +
    "technologie territoire territorial territoriale transport transports travail travaux union université urbaine urbain ville")
    .split(" ")
    .map(plain),
);

const isShouting = (t: string) => {
  const l = t.replace(/[^\p{L}]/gu, "");
  return l.length >= 6 && l.replace(/[^\p{Lu}]/gu, "").length / l.length >= 0.7;
};
const cap = (w: string) => w.replace(/\p{L}/u, (l) => l.toUpperCase());

/** Débuts et fins de mots toujours accentués en français, pour les mots absents du dictionnaire. */
const STEMS: [RegExp, string][] = [
  [/^(ex|in)terieur/, "$1térieur"], [/^electr/, "électr"], [/^equip/, "équip"], [/^energ/, "énerg"], [/^etanch/, "étanch"], [/^echafaud/, "échafaud"], [/^ecolo/, "écolo"],
  [/^metall/, "métall"], [/^develop/, "dévelop"], [/^realis/, "réalis"], [/^renov/, "rénov"], [/^rehabil/, "réhabil"], [/^amenag/, "aménag"], [/^demoli/, "démoli"], [/^desinf/, "désinf"],
  [/^deneig/, "déneig"], [/^decis/, "décis"], [/^impregn/, "imprégn"], [/^heli/, "héli"], [/^caren/, "carén"], [/^regul/, "régul"], [/^operat/, "opérat"], [/^medic/, "médic"], [/^veget/, "végét"],
  [/^telep/, "télép"], [/^numeri/, "numéri"], [/^patiss/, "pâtiss"], [/^prepar/, "prépar"], [/^reparat/, "réparat"], [/^securi/, "sécuri"], [/^cevennes$/, "cévennes"], [/^seche/, "sèche"],
];
const byRule = (w: string) =>
  STEMS.reduce((acc, [re, to]) => acc.replace(re, to), w).replace(/([^é])ee(s?)$/, "$1ée$2").replace(/iere(s?)$/, "ière$1");

/** Accents remis d'après le mot, son singulier ou son pluriel. */
function accent(low: string): string {
  const k = plain(low);
  const hit = ACCENTS.get(k);
  if (hit) return hit;
  if (k.length > 5 && k.endsWith("s")) {
    const one = ACCENTS.get(k.slice(0, -1));
    if (one) return `${one}s`;
  }
  const many = k.length > 4 ? ACCENTS.get(`${k}s`) : undefined;
  return many ? many.slice(0, -1) : byRule(low);
}

/** Un mot en capitales → sa forme lisible ; `proper` : noms propres du contexte (acheteur, ville). */
function readable(part: string, proper: Set<string>): string {
  if (/\d/.test(part) || !/\p{L}/u.test(part)) return part;
  const key = plain(part);
  // Déjà écrit normalement au milieu d'un titre en capitales
  if (part !== part.toUpperCase()) return part;
  if (ACRONYMS.has(part)) return part;
  if (PROPER.has(key)) return cap(PROPER.get(key)!);
  if (part.length <= 3 && !SHORT.has(key)) return proper.has(key) ? cap(part.toLowerCase()) : part;
  if (part.length <= 5 && !/[aeiouy]/.test(key)) return part;
  const out = accent(part.toLowerCase());
  return proper.has(key) ? cap(out) : out;
}

/** « A » seul : « à » devant un mot, sauf quand il désigne un lot, un bâtiment, une classe… */
const LABEL = /^(lot|lots|tranche|classe|type|zone|b[âa]timent|b[âa]t|groupe|cat[ée]gorie|bloc|hall|secteur|partie|phase|poste|section|annexe|option|aile|quai|et|ou|terminal)$/i;

/** Espace insécable avant la ponctuation double : jamais de « : » seul en début de ligne. */
const nb = (t: string) => t.replace(/ (?=[:;?!»](\s|$))/g, "\u00a0").replace(/« /g, "«\u00a0");

/** Titre d'offre lisible. `places` : acheteur, ville… dont les noms propres gardent leur majuscule. */
export function offerTitle(raw: string | null | undefined, ...places: (string | null | undefined)[]): string {
  const source = decodeEntities((raw ?? "").replace(/\s+/g, " ").trim());
  if (!isShouting(source)) return nb(source);
  const proper = new Set<string>();
  for (const p of places) for (const w of decodeEntities(p ?? "").split(/[^\p{L}]+/u)) if (w.length > 2 && !COMMON.has(plain(w)) && !SHORT.has(plain(w)) && !ACCENTS.has(plain(w))) proper.add(plain(w));
  const parts = source.replace(/_+/g, " ").replace(/\s+/g, " ").trim().split(/([^\p{L}\p{N}]+)/u);
  const words = parts.map((part, i) => {
    if (part === "A" && /\s$/.test(parts[i - 1] ?? "") && /^\s/.test(parts[i + 1] ?? "") && ((parts[i + 2] ?? "").length > 1 || /^['’]/.test(parts[i + 3] ?? "")) && !LABEL.test(parts[i - 2] ?? "")) return "à";
    // Article élidé : « L'EHPAD » → « l'EHPAD »
    if (/^(\p{L}|QU)$/u.test(part) && /^['’]/.test(parts[i + 1] ?? "")) return part.toLowerCase();
    // Sigle entre parenthèses, « (POEC) », ou ville : « COMMUNE DE … », « CH D'… », « … (72160) »
    if (/\($/.test(parts[i - 1] ?? "") && /^\)/.test(parts[i + 1] ?? "") && /^\p{Lu}{2,6}$/u.test(part) && !ACCENTS.has(plain(part))) return part;
    const town = (/^(DE|D|DU)$/.test(parts[i - 2] ?? "") && /^(COMMUNE|VILLE|MAIRIE|CH|CANTON|GARE|BOURG)$/.test(parts[i - 4] ?? "")) || (/^\s?\($/.test(parts[i + 1] ?? "") && /^\d{5}$/.test(parts[i + 2] ?? ""));
    if (town && part.length > 3 && part === part.toUpperCase() && !COMMON.has(plain(part)) && !ACCENTS.has(plain(part)) && !ACRONYMS.has(part) && /\p{L}/u.test(part)) return cap(PROPER.get(plain(part)) ?? part.toLowerCase());
    return readable(part, proper);
  });
  return nb(cap(words.join("")).replace(/\bà la réunion\b/g, "à La Réunion").replace(/([.?!] )(\p{Ll})/gu, (_, a: string, l: string) => a + l.toUpperCase()));
}

/** Acheteur lisible : « MAIRIE DE MOUVAUX » → « Mairie de Mouvaux » ; un sigle seul (« RATP », « 05 CHICAS ») est gardé. */
export function buyerLabel(raw: string | null | undefined): string {
  const source = decodeEntities((raw ?? "").replace(/\s+/g, " ").trim());
  if (!isShouting(source) || source.split(" ").filter((w) => /\p{L}{2,}/u.test(w)).length < 2) return source;
  return prettyName(source)
    .split(/([^\p{L}\p{N}]+)/u)
    .map((part) => {
      if (/\d/.test(part) || !/\p{L}/u.test(part)) return part;
      if (ACRONYMS.has(part.toUpperCase()) && part.length > 1 && !SHORT.has(plain(part))) return part.toUpperCase();
      const good = PROPER.get(plain(part)) ?? accent(part.toLowerCase());
      return part.charAt(0) === part.charAt(0).toLowerCase() ? (good === part.toLowerCase() ? part : good) : part === part.toUpperCase() && part.length > 1 ? part : cap(good);
    })
    .join("");
}

export type MarketKind = "Travaux" | "Fournitures" | "Services";
const KINDS: [RegExp, MarketKind][] = [[/travaux|works/i, "Travaux"], [/fournitures?|supplies/i, "Fournitures"], [/services?/i, "Services"]];

/**
 * Nature du marché lue dans le résumé de collecte (« Mairie de X — Marché de services »).
 * null si le résumé dit autre chose : il est alors affiché tel quel.
 */
export function marketKind(summary: string | null | undefined): MarketKind | null {
  const m = (summary ?? "").trim().match(/(?:^|— )Marché de ([\p{L}, ]+?)\.?$/u);
  return m ? (KINDS.find(([re]) => re.test(m[1]))?.[1] ?? null) : null;
}

const TED_NATURE: Record<string, string> = { works: "travaux", supplies: "fournitures", services: "services", combined: "travaux, fournitures et services" };
/** Nature publiée en anglais par TED (« supplies ») → mot français. */
export const frenchNature = (n: string | null): string | null => (n ? (TED_NATURE[n.toLowerCase()] ?? n) : n);
