/**
 * Découpage du mémoire technique en parties numérotées (« 3. Moyens humains »), pour les rédiger une à une.
 * Fonctions pures (testées).
 */
export type MemoirSection = { title: string; body: string; start: number; end: number; todo: number };

const HEAD = /^(\d{1,2})\.\s+(.+)$/;

export function splitSections(text: string): MemoirSection[] {
  const lines = text.split("\n");
  const heads: { line: number; title: string }[] = [];
  lines.forEach((l, i) => {
    const m = HEAD.exec(l.trim());
    if (m) heads.push({ line: i, title: l.trim() });
  });
  return heads.map((h, k) => {
    const end = k + 1 < heads.length ? heads[k + 1].line : lines.length;
    const body = lines.slice(h.line + 1, end).join("\n").trim();
    return { title: h.title, body, start: h.line, end, todo: (body.match(/\[À compléter/g) ?? []).length };
  });
}

/** Remplace le contenu d'une partie (le titre est conservé). */
export function replaceSection(text: string, title: string, body: string): string {
  const s = splitSections(text).find((x) => x.title === title);
  if (!s) return text;
  const lines = text.split("\n");
  return [...lines.slice(0, s.start + 1), "", body.trim(), "", ...lines.slice(s.end)].join("\n").replace(/\n{3,}/g, "\n\n");
}
