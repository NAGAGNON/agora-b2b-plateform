/**
 * Phrase « ce que nous faisons » des e-mails de campagne, à partir des textes saisis par le client.
 * Les clients écrivent souvent sans accents ni apostrophes (« societe de securite privee », « l.evenementiel »),
 * avec un slogan ou un texte coupé par la limite de saisie. On remet le français en forme et on garde une phrase
 * complète ; aucun fait n'est ajouté.
 */

/** Mots qui n'existent pas en français sans leur accent : la correction est sans ambiguïté. */
const ACCENTED = [
  "société", "sociétés", "sécurité", "privée", "privées", "spécialisée", "spécialisées", "spécialiste", "spécialistes", "événementiel", "événementielle",
  "événement", "événements", "qualité", "propreté", "expérience", "expériences", "équipe", "équipes", "région", "régions", "réactivité", "activité", "activités",
  "rénovation", "rénovations", "intérieur", "intérieure", "extérieur", "extérieure", "extérieurs", "électricité", "électricien", "électrique", "électriques",
  "bâtiment", "bâtiments", "dépannage", "réparation", "réparations", "création", "maçonnerie", "plâtrerie", "métallerie", "étanchéité", "façade", "façades",
  "déménagement", "déménagements", "métier", "métiers", "matériel", "matériels", "véhicule", "véhicules", "réseau", "réseaux", "énergie", "étude", "études",
  "hygiène", "désinfection", "hôtel", "hôtels", "numérique", "numériques", "ingénierie", "télécom", "télécoms", "médical", "médicale", "contrôle", "contrôles",
  "très", "après", "déjà", "copropriété", "copropriétés", "propriété", "réalisation", "réalisations", "prévention", "sûreté", "régulière", "régulières",
  "matière", "matières", "système", "systèmes", "fiabilité", "efficacité", "intérimaire", "diplômé", "diplômés", "agréé", "agréée", "certifiée", "certifiées",
];
const strip = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "");
const ACCENT_MAP = new Map(ACCENTED.map((w) => [strip(w), w]));

const withCase = (from: string, to: string) => (/^\p{Lu}/u.test(from) ? to.charAt(0).toUpperCase() + to.slice(1) : to);
const VOWEL = "aeiouyhàâäéèêëîïôöùûü";

/** Accents, apostrophes et espaces remis en place dans un texte saisi au clavier. */
export function tidyText(raw: string): string {
  return raw
    .replace(/\s+/g, " ")
    // « d exercer », « l.evenementiel » → « d'exercer », « l'événementiel »
    .replace(new RegExp(`(^|[\\s(,'’])([dl])(?:\\s|\\.)(?=[${VOWEL}]\\p{L}{2,})`, "giu"), (_, before: string, l: string) => `${before}${l}'`)
    // « la sécurité,accueil » → « la sécurité, accueil »
    .replace(/\s*,\s*(?=\p{L})/gu, ", ")
    .replace(/[\p{L}]+/gu, (w) => {
      if (w === w.toUpperCase() && w.length > 1) return w; // sigle ou nom en capitales : laissé tel quel
      const fixed = ACCENT_MAP.get(w.toLowerCase());
      return fixed ? withCase(w, fixed) : w;
    })
    .replace(/\bspecialis[eé](s?)(?=\s+(?:dans|en)\b)/g, "spécialisé$1")
    .replace(/\bsecirit[eé]\b/gi, (w) => withCase(w, "sécurité"))
    .replace(/(autorisation d['’]exercer) d[eé]livr[eé]e?(?=\s)/gi, "$1 délivrée")
    .replace(/\bprofes+ionn?el/gi, (w) => withCase(w, "professionnel"))
    .replace(/\bentreprenariat/gi, (w) => withCase(w, "entrepreneuriat"))
    .trim();
}

/** Première lettre en minuscule, sauf sigle ou marque (« PCSL », « WoodSpars », « RGE »). */
export function lowerFirst(t: string): string {
  const first = t.match(/^[\p{L}\p{M}]+/u)?.[0] ?? "";
  if (/\p{Lu}/u.test(first.slice(1))) return t;
  return t.charAt(0).toLowerCase() + t.slice(1);
}

/** Un point fort : « Certification : Autorisation… » → « certification : autorisation… ». */
export const pointText = (t: string) =>
  lowerFirst(tidyText(t).replace(/\.$/, "")).replace(/ : (\p{L}.*)$/u, (_, rest: string) => ` : ${lowerFirst(rest)}`);

/** Limite de saisie de l'accroche d'une fiche : un texte aussi long sans ponctuation finale a été coupé. */
const CUT_LENGTH = 150;
const ENDS = /[.!?…)»"]$/;

/** Première phrase complète ; un texte coupé en plein mot s'arrête à la dernière virgule. */
function firstSentence(t: string): string {
  const end = t.search(/[.!?…](?=\s+\p{Lu})/u);
  if (end > 0) return t.slice(0, end);
  if (t.length >= CUT_LENGTH && !ENDS.test(t)) {
    const comma = t.lastIndexOf(",");
    return comma > 30 ? t.slice(0, comma) : "";
  }
  return t.replace(/[.!?…]+$/, "");
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const SLOGAN = /^(l['’]excellence|la qualité|le meilleur|la meilleure|les meilleurs|bienvenue|votre satisfaction|toujours|parce que)\b/i;

/** Phrase au « nous » tirée d'un texte du client, ou null si le texte ne dit pas ce que fait l'entreprise. */
function sentence(raw: string | null | undefined, names: string[]): string | null {
  if (!raw) return null;
  const name = `(?:${names.filter(Boolean).map(escapeRe).join("|") || "(?!)"})`;
  let t = firstSentence(tidyText(raw)).replace(/\s+[-–—]\s+/g, (m, at: number) => (at < 60 && new RegExp(`^${name}$`, "i").test(raw.trim().slice(0, at)) ? m : ", "));
  const is = t.match(new RegExp(`^(?:${name}\\s+est|nous sommes)\\s+(?=une?\\s|sp[ée]cialis)`, "i"));
  if (is) {
    t = t.slice(is[0].length).replace(/, qui .*$/i, "");
    return `Nous sommes ${t.replace(/^sp[ée]cialis[ée]e?s?\b/i, "spécialisés")}.`;
  }
  t = t.replace(new RegExp(`^${name}\\s*[–—:,-]\\s*`, "i"), "").trim();
  if (t.split(" ").length < 2 || SLOGAN.test(t)) return null;
  if (/^votre\s/i.test(t)) return `Nous pouvons être ${lowerFirst(t)}.`;
  const pro = t.match(/^(expert|spécialiste)e?s?\s+(?=(?:en|de|du|des|dans)\b|d['’])/i);
  if (pro) return `Nous sommes ${pro[1].toLowerCase()}s ${t.slice(pro[0].length)}.`;
  if (/^une?\s+(entreprise|société|cabinet|agence|bureau)\b/i.test(t)) return `Nous sommes ${lowerFirst(t)}.`;
  if (/^(entreprise|société|agence)\b/i.test(t)) return `Nous sommes une ${lowerFirst(t)}.`;
  if (/^(cabinet|bureau)\b/i.test(t)) return `Nous sommes un ${lowerFirst(t)}.`;
  return `Notre activité : ${lowerFirst(t)}.`;
}

/** Ce que fait l'entreprise présentée : son annonce, sinon sa fiche, sinon son métier. */
export function activitySentence(p: { names: string[]; headline?: string | null; tagline?: string | null; description?: string | null; activity?: string | null }): string | null {
  const main = sentence(p.headline ?? p.tagline, p.names);
  if (main) return main;
  // Accroche inutilisable (slogan, un seul mot) : la phrase de présentation « X est une entreprise… » de la fiche
  const name = p.names.filter(Boolean).map(escapeRe).join("|");
  if ((p.headline ?? p.tagline) && p.description && name) {
    const m = tidyText(p.description).match(new RegExp(`(?:^|[.!?]\\s+)((?:${name})\\s+est\\s+(?:une?|sp[ée]cialis)[^.!?…]{10,220})[.!?]`, "i"));
    if (m) return sentence(m[1], p.names);
  }
  return p.activity ? `Notre activité : ${p.activity}.` : null;
}
