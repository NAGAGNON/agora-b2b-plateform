type Page<T> = PromiseLike<{ data: T[] | null; error: { message: string } | null }>;

/** Une seule réponse de la base contient au plus 1 000 lignes, quelle que soit la limite demandée. */
export const PAGE_ROWS = 1000;
/** Au-delà d'environ 640 identifiants dans une même adresse, la base refuse la lecture (erreur 400). */
export const IDS_PER_READ = 200;

async function read<T>(page: () => Page<T>): Promise<T[]> {
  let r = await page();
  if (r.error) r = await page(); // incident passager : un seul nouvel essai
  // Jamais de résultat vide à la place d'une erreur : un client verrait « 0 fiche ouverte » alors qu'il en a
  if (r.error) throw new Error(r.error.message);
  return r.data ?? [];
}

/** Toutes les lignes d'une lecture, page par page. La requête doit être triée pour que les pages ne se chevauchent pas. */
export async function allRows<T>(page: (from: number, to: number) => Page<T>, max = 20_000): Promise<T[]> {
  const out: T[] = [];
  while (out.length < max) {
    const rows = await read(() => page(out.length, out.length + PAGE_ROWS - 1));
    out.push(...rows);
    if (rows.length < PAGE_ROWS) break;
  }
  return out;
}

/** Lignes correspondant à une longue liste d'identifiants, lues par petits groupes. */
export async function rowsByIds<T>(ids: string[], page: (part: string[]) => Page<T>): Promise<T[]> {
  const parts = Array.from({ length: Math.ceil(ids.length / IDS_PER_READ) }, (_, i) => ids.slice(i * IDS_PER_READ, (i + 1) * IDS_PER_READ));
  return (await Promise.all(parts.map((p) => read(() => page(p))))).flat();
}
