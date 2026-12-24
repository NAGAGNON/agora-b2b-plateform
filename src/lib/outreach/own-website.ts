/** Pages d'annuaire enregistrées comme « site » à l'import : elles ne mènent pas chez l'entreprise. */
const DIRECTORIES = ["qualit-enr.org", "societe.com", "pagesjaunes.fr", "verif.com", "pappers.fr", "mappy.com"];

/** Site de l'entreprise, ou rien si l'adresse connue est celle d'un annuaire ou n'est pas une adresse valable. */
export function ownWebsite(url: string | null | undefined): string | null {
  const raw = url?.trim();
  if (!raw) return null;
  try {
    const u = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
    const host = u.hostname.toLowerCase().replace(/^www\./, "");
    if (!host.includes(".") || DIRECTORIES.some((d) => host === d || host.endsWith(`.${d}`))) return null;
    return u.toString();
  } catch {
    return null;
  }
}
