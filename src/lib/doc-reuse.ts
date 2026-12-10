/**
 * Pièces administratives qui servent pour plusieurs candidatures (Kbis, attestations, assurance…) :
 * une pièce déjà cochée sur une autre candidature, et encore valable, n'est pas redemandée comme
 * si elle était nouvelle. Les pièces propres à un marché (DC1, mémoire, devis, acte d'engagement) ne
 * sont jamais reprises.
 */
export type DocKind = "kbis" | "urssaf" | "fiscale" | "assurance" | "rib" | "statuts" | "pouvoir";

const KINDS: { kind: DocKind; re: RegExp; validDays: number; label: string }[] = [
  { kind: "kbis", re: /\bk-?bis\b|extrait d'immatriculation|registre du commerce/i, validDays: 90, label: "s'il a moins de 3 mois" },
  { kind: "urssaf", re: /urssaf|attestation de vigilance|cotisations sociales/i, validDays: 180, label: "s'il a moins de 6 mois" },
  { kind: "fiscale", re: /r[ée]gularit[ée] fiscale|attestation fiscale|imp[ôo]ts/i, validDays: 365, label: "s'il date de cette année" },
  { kind: "assurance", re: /assurance|responsabilit[ée] civile|d[ée]cennale/i, validDays: 365, label: "s'il est toujours en cours de validité" },
  { kind: "rib", re: /\brib\b|relev[ée] d'identit[ée] bancaire/i, validDays: 3650, label: "" },
  { kind: "statuts", re: /\bstatuts\b/i, validDays: 3650, label: "" },
  { kind: "pouvoir", re: /d[ée]l[ée]gation de (signature|pouvoir)|pouvoir du signataire/i, validDays: 365, label: "" },
];
const MARKET_SPECIFIC = /\bdc ?[1-4]\b|m[ée]moire|devis|bpu|dpgf|dqe|acte d'engagement|\bae\b|cctp|ccap|r[èe]glement de (la )?consultation/i;

export function docKind(name: string): DocKind | null {
  if (MARKET_SPECIFIC.test(name)) return null;
  return KINDS.find((k) => k.re.test(name))?.kind ?? null;
}

export function kindInfo(kind: DocKind) {
  return KINDS.find((k) => k.kind === kind)!;
}

/** Pièce déjà fournie ailleurs, si elle est encore valable : offre et date. */
export type Reused = Partial<Record<DocKind, { offer: string; at: string; validity: string }>>;

export function reusableDocs(others: { title: string; at: string; docs: string[] }[], now = Date.now()): Reused {
  const out: Reused = {};
  for (const o of others) {
    for (const name of o.docs) {
      const kind = docKind(name);
      if (!kind) continue;
      const info = kindInfo(kind);
      if (now - new Date(o.at).getTime() > info.validDays * 86_400_000) continue;
      const prev = out[kind];
      if (!prev || prev.at < o.at) out[kind] = { offer: o.title, at: o.at, validity: info.label };
    }
  }
  return out;
}

/**
 * Statut d'une pièce d'après la phrase de l'annonce : conditionnelle (« le cas échéant », « en cas de
 * groupement »…), recommandée (« facultatif », « souhaité »…) ; sinon obligatoire. Dans le doute :
 * obligatoire (une pièce manquante peut faire écarter le dossier).
 */
export type DocRequirement = "required" | "conditional" | "recommended";
const CONDITIONAL = /le cas [ée]ch[ée]ant|en cas de|si (le|la|les|l'|vous|votre|l'entreprise|le candidat|le soumissionnaire)\b|pour les? (groupements?|sous-traitants?|candidats? (étrangers|établis))|lorsque|uniquement si|s'il y a lieu/i;
const RECOMMENDED = /facultati(f|ve)|recommand[ée]|souhait[ée]|si possible|[àa] titre indicatif|optionnel(le)?|conseill[ée]/i;
export function docRequirement(name: string): DocRequirement {
  if (RECOMMENDED.test(name)) return "recommended";
  if (CONDITIONAL.test(name)) return "conditional";
  return "required";
}
