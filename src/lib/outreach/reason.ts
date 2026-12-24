/**
 * Raison concrète d'écrire à CETTE entreprise : un syndic, un gîte et un notaire n'achètent pas la même chose à une
 * société de nettoyage. À partir de l'activité du destinataire et du métier du client, on obtient la première phrase
 * (« vous gérez des immeubles »), la prestation qui le concerne et une question simple à laquelle répondre.
 *
 * Rien n'est inventé : une prestation n'est citée que si le client l'écrit lui-même dans son annonce ou sa fiche
 * (`needs`). Sans correspondance, l'e-mail garde sa rédaction générale.
 */
export type BuyerKind = "conciergerie" | "syndic" | "agence" | "hebergement" | "restaurant" | "commerce" | "sante" | "bureau" | "architecte" | "constructeur" | "artisan" | "proprete" | "industrie";

/** Famille du destinataire d'après l'activité relevée sur son site (conciergerie, hébergement), sinon son code NAF ; null si elle est ambiguë. */
export function buyerKind(naf: string | null | undefined, label?: string | null): BuyerKind | null {
  if (/\bconcierg/i.test(label ?? "")) return "conciergerie";
  if (/hébergement touristique/i.test(label ?? "")) return "hebergement";
  const n = (naf ?? "").toUpperCase().replace(/\s/g, "");
  if (!/^\d{2}\.?\d/.test(n)) return null;
  const c = n.includes(".") ? n : `${n.slice(0, 2)}.${n.slice(2)}`;
  if (c.startsWith("68.32")) return "syndic";
  if (c.startsWith("68.31")) return "agence";
  if (/^55\.(10|20|30)/.test(c)) return "hebergement";
  if (/^56\.(10|30)/.test(c)) return "restaurant";
  if (/^(47\.|96\.02)/.test(c) && !/^47\.(8|9)/.test(c)) return "commerce";
  if (/^86\.2/.test(c)) return "sante";
  if (/^71\.1/.test(c)) return "architecte";
  if (/^(64\.19|66\.|69\.|70\.22|82\.11|78\.)/.test(c)) return "bureau";
  if (/^(41\.20|42\.)/.test(c)) return "constructeur";
  if (/^43\./.test(c)) return "artisan";
  if (/^81\.2/.test(c)) return "proprete";
  if (/^(10|11|13|14|15|16|17|18|20|21|22|23|24|25|26|27|28|29|30|31|32)\./.test(c)) return "industrie";
  return null;
}

export type Reason = {
  /** « vous gérez des immeubles à Rennes » : suit « Je vous écris parce que » */
  because: string;
  /** « l'entretien des parties communes » : prestation citée par le client */
  service: string;
  question: string;
  /** Objet de l'e-mail, court et concret */
  subject: string;
};
/** `told` : seulement si le client l'écrit (jamais déduit de son seul métier). */
type Rule = { needs: RegExp; service: string; question: string; subject: string; told?: boolean };

const BECAUSE: Record<BuyerKind, (at: string) => string> = {
  conciergerie: (at) => `vous gérez des locations de courte durée${at}`,
  syndic: (at) => `vous gérez des immeubles${at}`,
  agence: (at) => `vous vendez et louez des biens${at}`,
  hebergement: (at) => `vous accueillez des voyageurs${at}`,
  restaurant: (at) => `vous recevez des clients toute la journée${at}`,
  commerce: (at) => `vous recevez des clients toute la journée${at}`,
  sante: (at) => `vous recevez des patients${at}`,
  bureau: (at) => `vous recevez du monde dans vos bureaux${at}`,
  architecte: (at) => `vous suivez des chantiers${at}`,
  constructeur: (at) => `vous menez des chantiers${at}`,
  artisan: (at) => `vous intervenez sur des chantiers${at}`,
  proprete: (at) => `vous travaillez aussi dans la propreté${at}`,
  industrie: (at) => `vous avez un site de production${at}`,
};

const COPRO: Rule = { needs: /copropri|parties communes/, service: "l'entretien des parties communes de copropriétés", question: "Cherchez-vous quelqu'un en ce moment pour un de vos immeubles, ou pour un remplacement ?", subject: "Entretien de vos immeubles" };
const LOCAUX: Rule = { needs: /bureau|locaux/, service: "l'entretien de bureaux et de locaux professionnels", question: "Qui s'occupe du ménage de vos locaux aujourd'hui ?", subject: "Le ménage de vos locaux" };
const SEJOURS: Rule = { needs: /airbnb|courte duree|gite|locations? saisonni/, service: "le ménage de logements entre deux séjours", question: "Avez-vous déjà quelqu'un pour le ménage entre deux séjours ?", subject: "Le ménage entre deux séjours" };
const CONCIERGERIE: Rule = { ...SEJOURS, question: "Avez-vous parfois besoin de renfort pour le ménage entre deux séjours ?", subject: "Renfort sur vos ménages", told: true };
const CHANTIER: Rule = { needs: /fins? de chantier|apres (?:travaux|chantier)/, service: "le nettoyage de fin de chantier", question: "Qui fait le nettoyage quand vous livrez un chantier ?", subject: "Nettoyage de fin de chantier" };
const REMISE: Rule = { needs: /remises? en etat|fins? de chantier|apres travaux/, service: "la remise en état de logements et de locaux", question: "Vous arrive-t-il d'avoir un logement à remettre en état avant une visite ou une entrée dans les lieux ?", subject: "Remise en état de logements" };
const VITRES: Rule = { needs: /vitr/, service: "le nettoyage de vitrines et de locaux", question: "Qui s'occupe de vos vitrines et du ménage aujourd'hui ?", subject: "Vos vitrines et vos locaux" };
const RENFORT: Rule = { needs: /sous-? ?traitan/, service: "des missions de nettoyage en sous-traitance", question: "Vous arrive-t-il d'avoir besoin de renfort ou de sous-traiter une partie de vos contrats ?", subject: "Renfort en nettoyage", told: true };

const TRAVAUX = /travaux|renovation|peinture|maconnerie|plomberie|carrelage|platrerie|batiment|menuiserie/;
const VERTS = /espaces? verts?|jardin|paysag|elagage|tonte/;
const GARDE = /securite|gardiennage|surveillance/;

/** Par métier du client, puis par famille de destinataire : les prestations possibles, la plus parlante d'abord. */
const RULES: Record<string, Partial<Record<BuyerKind, Rule[]>>> = {
  "nettoyage-proprete": {
    conciergerie: [CONCIERGERIE],
    syndic: [COPRO, REMISE],
    agence: [REMISE, COPRO, SEJOURS],
    hebergement: [SEJOURS, LOCAUX],
    restaurant: [VITRES, LOCAUX],
    commerce: [VITRES, LOCAUX],
    sante: [LOCAUX],
    bureau: [LOCAUX],
    architecte: [CHANTIER, LOCAUX],
    constructeur: [CHANTIER],
    artisan: [CHANTIER],
    proprete: [RENFORT],
  },
  "travaux-btp": {
    syndic: [{ needs: TRAVAUX, service: "des travaux dans les immeubles et les logements", question: "Avez-vous des travaux prévus dans un de vos immeubles ces prochains mois ?", subject: "Travaux dans vos immeubles" }],
    agence: [{ needs: TRAVAUX, service: "la rénovation de logements", question: "Vous arrive-t-il d'avoir un logement à rafraîchir avant une vente ou une location ?", subject: "Rafraîchir un logement avant la vente" }],
    hebergement: [{ needs: TRAVAUX, service: "des travaux dans les locaux qui reçoivent du public", question: "Avez-vous des travaux prévus dans votre établissement cette année ?", subject: "Travaux dans votre établissement" }],
    architecte: [{ needs: TRAVAUX, service: "des travaux du bâtiment", question: "Cherchez-vous des entreprises à consulter pour vos prochains projets ?", subject: "Vos prochains projets" }],
    constructeur: [{ needs: TRAVAUX, service: "des travaux du bâtiment", question: "Avez-vous besoin d'un sous-traitant ou de renfort sur un de vos prochains chantiers ?", subject: "Renfort sur vos chantiers" }],
  },
  "espaces-verts": {
    syndic: [{ needs: VERTS, service: "l'entretien d'espaces verts", question: "Qui entretient les espaces verts de vos immeubles aujourd'hui ?", subject: "Espaces verts de vos immeubles" }],
    hebergement: [{ needs: VERTS, service: "l'entretien d'espaces verts", question: "Qui entretient vos espaces verts aujourd'hui ?", subject: "Vos espaces verts" }],
    constructeur: [{ needs: VERTS, service: "l'aménagement et l'entretien d'espaces verts", question: "Qui s'occupe des extérieurs quand vous livrez un chantier ?", subject: "Les extérieurs de vos chantiers" }],
  },
  "securite-surete": {
    constructeur: [{ needs: GARDE, service: "la surveillance de sites", question: "Comment protégez-vous vos chantiers la nuit et le week-end ?", subject: "Surveillance de vos chantiers" }],
    hebergement: [{ needs: GARDE, service: "la surveillance d'établissements et d'événements", question: "Qui assure la sécurité de votre établissement aujourd'hui ?", subject: "Sécurité de votre établissement" }],
    commerce: [{ needs: GARDE, service: "la surveillance d'établissements", question: "Qui assure la sécurité de votre magasin aujourd'hui ?", subject: "Sécurité de votre magasin" }],
  },
  "informatique": Object.fromEntries(
    (["bureau", "sante", "commerce", "architecte", "agence"] as const).map((k) => [k, [{ needs: /informatique|maintenance|infogerance|reseau|depannage/, service: "l'informatique des petites entreprises", question: "Qui s'occupe de votre informatique aujourd'hui, et en êtes-vous content ?", subject: "Votre informatique" }]]),
  ),
  "maintenance-industrielle": {
    industrie: [{ needs: /maintenance|depannage|reparation/, service: "la maintenance de sites industriels", question: "Qui intervient chez vous quand une machine tombe en panne ?", subject: "Maintenance de vos machines" }],
  },
  "transport-logistique": {
    constructeur: [{ needs: /transport|livraison/, service: "le transport et la livraison", question: "Comment gérez-vous vos livraisons sur les chantiers aujourd'hui ?", subject: "Livraisons sur vos chantiers" }],
    industrie: [{ needs: /transport|livraison/, service: "le transport et la livraison", question: "Comment gérez-vous vos livraisons aujourd'hui ?", subject: "Vos livraisons" }],
  },
};
RULES["batiment-technique"] = RULES["travaux-btp"];

/** Client qui n'a rien écrit sur sa fiche : on cite seulement son métier déclaré, sans détailler de prestation. */
const TRADE: Record<string, string> = {
  "nettoyage-proprete": "des services de nettoyage",
  "travaux-btp": "des travaux du bâtiment",
  "batiment-technique": "des travaux du bâtiment",
  "espaces-verts": "l'entretien d'espaces verts",
  "securite-surete": "des services de sécurité",
  "informatique": "des services informatiques",
  "maintenance-industrielle": "la maintenance industrielle",
  "transport-logistique": "le transport de marchandises",
};

/** Secteur trop général (« services aux entreprises ») : le métier se lit dans les textes du client. */
const TRADE_WORDS: [RegExp, string][] = [
  [/nettoyage|proprete|menage/, "nettoyage-proprete"],
  [/gardiennage|securite privee|agents? de securite/, "securite-surete"],
  [/espaces? verts?|paysagiste/, "espaces-verts"],
];

const plain = (t: string) => t.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/** « à Rennes », « au Rheu », « aux Portes du Coglais », « à La Mézière ». */
export function atCity(city: string | null | undefined): string {
  const c = (city ?? "").trim();
  if (!c) return "";
  if (/^le\s/i.test(c)) return ` au ${c.slice(3).trim()}`;
  if (/^les\s/i.test(c)) return ` aux ${c.slice(4).trim()}`;
  return ` à ${c}`;
}

export function reasonFor(p: { sector: string | null; texts: (string | null | undefined)[]; naf: string | null | undefined; label?: string | null; city: string | null }): Reason | null {
  const kind = buyerKind(p.naf, p.label);
  if (!kind) return null;
  const said = plain(p.texts.filter(Boolean).join(" "));
  const trade = p.sector && RULES[p.sector] ? p.sector : (TRADE_WORDS.find(([re]) => re.test(said))?.[1] ?? null);
  const rules = trade ? RULES[trade]?.[kind] : undefined;
  if (!trade || !rules) return null;
  const rule = rules.find((r) => r.needs.test(said)) ?? (said.trim() ? undefined : rules.find((r) => !r.told));
  if (!rule) return null;
  return { because: BECAUSE[kind](atCity(p.city)), service: rule.needs.test(said) ? rule.service : TRADE[trade], question: rule.question, subject: rule.subject };
}

/** « de + le ménage » → « du ménage », « de + des travaux » → « des travaux », « de + l'entretien » → « de l'entretien ». */
export function ofService(service: string): string {
  if (/^le\s/.test(service)) return `du ${service.slice(3)}`;
  if (/^des\s/.test(service)) return service;
  return `de ${service}`;
}

/** « de façon ponctuelle ou régulière », seulement si le client dit faire les deux. */
export function rhythm(texts: (string | null | undefined)[]): string {
  const said = plain(texts.filter(Boolean).join(" "));
  return /ponctuel/.test(said) && /regulier/.test(said) ? ", de façon ponctuelle ou régulière" : "";
}

/** Le client écrit lui-même « devis gratuit » : c'est ce qu'on propose, au lieu d'un appel de 10 minutes. */
export function freeQuote(texts: (string | null | undefined)[]): string | null {
  return texts.some((t) => t && /devis\s+(?:\p{L}+\s+et\s+)?gratuit/iu.test(t)) ? "un devis gratuit" : null;
}
