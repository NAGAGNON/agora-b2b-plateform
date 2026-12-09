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
  return ordered.map(cap).join(" ");
}
