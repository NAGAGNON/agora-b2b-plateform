/**
 * Mise en forme des noms et des textes insérés dans les e-mails des campagnes.
 * Les noms viennent souvent du registre officiel, tout en capitales et avec la forme juridique
 * (« EURL CLIMATHERM », « REVERCHON GEORGES ET FILS ») ; les clients écrivent parfois tout en minuscules
 * (« vanessa dupont »). On les rend lisibles sans rien inventer : seules la casse et la forme juridique changent.
 */

const LEGAL = /^(?:(?:entreprise individuelle|e\.?i\.?r\.?l|e\.?u\.?r\.?l|s\.?a\.?r\.?l|s\.?a\.?s\.?u|s\.?a\.?s|s\.?a|s\.?c\.?i|s\.?n\.?c|selarl|selas|scop|ei)\.?\s+)+|(?:\s+(?:eurl|sarl|sasu|sas|sa|sci|snc|eirl|ei|selarl|selas|scop))+\.?$/i;
const SMALL = new Set(["et", "de", "du", "des", "la", "le", "les", "en", "sur", "sous", "au", "aux", "à", "a", "pour", "par"]);
const VOWEL = /[aeiouyàâäéèêëîïôöùûü]/i;
const FORMS = new Set(["eurl", "sarl", "sasu", "sas", "sa", "sci", "snc", "eirl", "ei", "selarl", "selas", "scop"]);

/** Trois lettres imprononçables (« ATP », « ACP ») : un sigle, sauf ces vrais mots. */
const SHORT_WORDS = new Set(["art", "arc", "arts", "arcs", "ets", "est", "alp", "and", "elf", "ans", "ors"]);
const isAcronym = (l: string) => /^[aeiou][^aeiouyàâäéèêëîïôöùûü]{2}$/i.test(l) && !SHORT_WORDS.has(l.toLowerCase());

/** Mot en capitales : « FILS » → « Fils » ; sigle sans voyelle (« JD », « MJ ») ou à points (« A.B. ») gardé. */
function word(w: string, first: boolean): string {
  if (!w) return w;
  const letters = w.replace(/[^\p{L}]/gu, "");
  if (letters.length > 0 && letters.length <= 4 && !VOWEL.test(letters)) return w.toUpperCase();
  if (isAcronym(letters)) return w.toUpperCase();
  if (/^(\p{L}\.){2,}\p{L}?\.?$/u.test(w)) return w.toUpperCase();
  // « A.B.MENUISERIE » → « A.B. Menuiserie »
  const initials = w.match(/^((?:\p{L}\.){2,})(\p{L}{2,})$/u);
  if (initials) return `${initials[1].toUpperCase()} ${word(initials[2], false)}`;
  if (FORMS.has(w.toLowerCase())) return w.toUpperCase();
  const low = w.toLowerCase();
  if (!first && SMALL.has(low)) return low;
  // « D'ARC » → « d'Arc », « PY-ELIAS » → « Py-Elias »
  const out = low.replace(/(^|[-'’])(\p{L})/gu, (_, a: string, l: string) => a + l.toUpperCase());
  return !first && /^[dl]['’]/i.test(out) ? out.charAt(0).toLowerCase() + out.slice(1) : out;
}

const isUpper = (s: string) => {
  const l = s.replace(/[^\p{L}]/gu, "");
  return l.length > 1 && l === l.toUpperCase() && l !== l.toLowerCase();
};
const isLower = (s: string) => {
  const l = s.replace(/[^\p{L}]/gu, "");
  return l.length > 1 && l === l.toLowerCase() && l !== l.toUpperCase();
};

/** Nom d'entreprise ou de personne lisible : « EURL CLIMATHERM » → « Climatherm », « vanessa dupont » → « Vanessa Dupont ». */
export function prettyName(raw: string | null | undefined): string {
  const n = (raw ?? "").replace(/\s+/g, " ").trim();
  if (!n) return n;
  let stripped = n.replace(LEGAL, "").trim() || n;
  // « SCI DU MOULIN » : sans la forme juridique, le nom ne tiendrait pas debout (« Du Moulin ») → on la garde
  if (SMALL.has(stripped.split(" ")[0].toLowerCase())) stripped = n;
  if (!isUpper(stripped) && !isLower(stripped)) return stripped;
  // Nom entier de deux ou trois lettres (« AXA », « LEA ») : un sigle ou une marque, gardé tel quel
  if (/^\p{Lu}{2,3}$/u.test(stripped)) return stripped;
  return stripped
    .split(" ")
    .map((w, i) => word(w, i === 0))
    .join(" ");
}

/** Ville lisible : « SAINT-ETIENNE » → « Saint-Etienne » (les accents absents du registre ne sont pas devinés). */
export function prettyCity(raw: string | null | undefined): string {
  // Code postal saisi avec la ville, ou à sa place (« 26000 Valence », « 93420 ») : jamais écrit comme une ville
  const c = (raw ?? "").replace(/\(?\b\d{5}\b\)?/g, " ").replace(/\s+/g, " ").replace(/^[\s,-]+|[\s,-]+$/g, "");
  if (!c || !isUpper(c)) return c;
  return c
    .toLowerCase()
    .replace(/(^|[\s-])(\p{L})/gu, (_, a: string, l: string) => a + l.toUpperCase())
    .replace(/-(Sur|Sous|Les|Le|La|En|De|Du|Des|Et|Aux|Au)-/g, (m) => m.toLowerCase());
}

/** Accents perdus quand le texte est tapé en capitales, sur les mots de métier les plus courants. */
const ACCENTS: [RegExp, string][] = [
  [/\brenovation/g, "rénovation"], [/\binterieur/g, "intérieur"], [/\bexterieur/g, "extérieur"], [/\belectricit/g, "électricit"],
  [/\belectri/g, "électri"], [/\bbatiment/g, "bâtiment"], [/\bsecurit/g, "sécurit"], [/\bproprete\b/g, "propreté"],
  [/\bqualite\b/g, "qualité"], [/\bdepannage/g, "dépannage"], [/\breparation/g, "réparation"], [/\bcreation/g, "création"],
  [/\bmaconnerie/g, "maçonnerie"], [/\bplatrerie/g, "plâtrerie"], [/\bequipe/g, "équipe"],[/\bmetallerie/g, "métallerie"], [/\bspecialis/g, "spécialis"], [/\bexperien/g, "expérien"], [/\brealis/g, "réalis"],
  [/\bdemenagement/g, "déménagement"], [/\betancheite/g, "étanchéité"], [/\bfacade/g, "façade"],
];

/** Texte saisi tout en capitales (« NETTOYAGE DE BUREAUX ») : remis en minuscules, sigles courts gardés. */
export function sentenceCase(raw: string | null | undefined): string {
  const t = (raw ?? "").replace(/\s+/g, " ").trim();
  const letters = t.replace(/[^\p{L}]/gu, "");
  if (letters.length < 6) return t;
  const upper = letters.replace(/[^\p{Lu}]/gu, "").length;
  if (upper / letters.length < 0.7) return t;
  const lowered = t
    .split(" ")
    .map((w) => {
      const l = w.replace(/[^\p{L}]/gu, "");
      return l.length > 0 && l.length <= 4 && !VOWEL.test(l) ? w : w.toLowerCase();
    })
    .join(" ");
  return ACCENTS.reduce((acc, [re, to]) => acc.replace(re, to), lowered);
}
