/** Prénoms courants (sans accent) : servent seulement à remettre le prénom avant le nom. */
const FIRST_NAMES = new Set(
  ("adam adele adrien ahmed alain alexandra alexandre alexis ali alice aline amandine amelie amin amine amina anais andre angelique anne anthony antoine arnaud arthur audrey aurelie aurelien aziz " +
    "baptiste benjamin benoit bernard bertrand bruno camille carine carole caroline catherine cedric celine charlotte christelle christian christine christophe claire claude clement corinne cyril cyrille " +
    "damien daniel david delphine denis didier dominique donovan elena elise elodie emilie emma emmanuel emmanuelle enzo eric erwan estelle etienne eva fabien fabienne fabrice fanny farid fatima florence florent florian francis franck francois francoise frederic " +
    "gael gaelle gerard gilles gregory guillaume guy hakim hamza hassan helene henri herve hugo hugues ibrahim ilyes isabelle jacques jean jeremy jerome joel johan johann john jonathan jordan joseph julia julie julien justine karim karine kevin khalid " +
    "laetitia laura laure laurence laurent lea lionel lola lorenzo louis luc lucas lucie ludovic magali malika manon marc marie marine marion martine mathieu mathilde matthieu maxime mehdi melanie melik melissa michael michel mick mickael mohamed mohammed morgan moussa mustapha myriam " +
    "nadia nathalie nicolas noemie noureddine olivier omar pascal patrice patricia patrick paul pauline philippe pierre quentin rachid raphael raymond remi remy ricardo richard robert rodolphe romain sabrina said samir samira samuel sandra sandrine sarah sebastien severine simon sofia sonia sophie stephane stephanie steven sylvain sylvie " +
    "thibault thierry thomas valerie vanessa veronique victor vincent virginie william xavier yacine yann yannick yasmine yassine youssef yves yvan zoe").split(" "),
);

/**
 * Nom de la personne qui signe les e-mails d'une campagne (méthode lemlist : un e-mail vient d'une personne,
 * pas d'une marque). Tiré du nom saisi par le client à l'inscription ; rien n'est inventé : si le nom n'est pas
 * exploitable (adresse e-mail, nom de l'entreprise, compte générique, un seul mot), on n'en met pas.
 */
export function senderPerson(fullName: string | null | undefined, companyName: string): string | null {
  const raw = (fullName ?? "").trim().replace(/\s+/g, " ");
  if (!raw || raw.includes("@") || /\d/.test(raw)) return null;
  const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z]/g, "");
  if (norm(raw) === norm(companyName) || /^(admin|equipe|team|contact|service|societe|sasu?|sarl|eurl)/.test(norm(raw))) return null;
  const words = raw.split(" ");
  if (words.length < 2 || words.length > 4) return null;
  const cap = (w: string) => w.toLowerCase().replace(/(^|[-'])(\p{L})/gu, (_, a: string, l: string) => a + l.toUpperCase());
  // « VIAUD Cedric » : le mot en capitales est le nom de famille, on le met après le prénom
  const isUpper = (w: string) => w.length > 1 && w === w.toUpperCase() && w !== w.toLowerCase();
  const upper = words.filter(isUpper);
  const ordered = upper.length && upper.length < words.length ? [...words.filter((w) => !isUpper(w)), ...upper] : words;
  // « charlotin ricardo » : même casse partout, mais le dernier mot est un prénom courant et pas le premier
  const isFirst = (w: string) => FIRST_NAMES.has(norm(w));
  if (!upper.length || upper.length === words.length) {
    const last = ordered[ordered.length - 1];
    if (isFirst(last) && !isFirst(ordered[0])) return [last, ...ordered.slice(0, -1)].map(cap).join(" ");
  }
  return ordered.map(cap).join(" ");
}
