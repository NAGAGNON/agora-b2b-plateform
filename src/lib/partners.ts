/**
 * Partenaires recommandés sur les fiches de candidature.
 * Les textes et tarifs viennent du partenaire (plaquette envoyée au fondateur) : ne rien inventer ici.
 */
export type PartnerService = { key: string; title: string; detail?: string; price: string; question: string };

export type Partner = {
  key: string;
  companyId: string;
  slug: string;
  brand: string;
  person: string;
  role: string;
  tagline: string;
  photo: string;
  fromPrice: string;
  pitch: string[];
  services: PartnerService[];
  phone: string;
  website: string;
  commission: number;
};

export const CERESIO: Partner = {
  key: "ceresio",
  companyId: "9d636fcd-dd85-400e-b2e4-d05685ed5670",
  slug: "ceresio",
  brand: "Céresio",
  person: "Régine Moullet",
  role: "Prestataire marchés publics",
  tagline: "Le savoir-faire marché",
  photo: "/partners/regine-moullet.jpg",
  fromPrice: "50 €",
  pitch: [
    "Plus de 15 ans d'expérience dans les marchés publics",
    "Elle a travaillé du côté des acheteurs : elle sait ce qu'ils attendent",
    "Tout secteur d'activité, dossier simple ou complexe",
  ],
  services: [
    { key: "detection", title: "Détection des appels d'offres", detail: "Entretien préalable de 2 h offert", price: "50 € / mois", question: "Je voudrais recevoir les appels d'offres qui correspondent à mon activité." },
    { key: "dossier", title: "Constitution du dossier de candidature", price: "80 € / dossier", question: "J'ai besoin d'aide pour constituer mon dossier de candidature." },
    { key: "clauses", title: "Clauses sociales et environnementales", price: "450 €", question: "J'ai besoin d'aide pour répondre aux clauses sociales et environnementales." },
    { key: "relecture", title: "Relecture et amélioration de votre dossier", detail: "Dossier simple", price: "450 €", question: "J'aimerais une relecture de mon dossier avant de le déposer." },
    { key: "memoire", title: "Rédaction du mémoire technique", detail: "Travail sur mesure adapté à votre entreprise", price: "1 100 € (dossier simple)", question: "J'aimerais que vous rédigiez mon mémoire technique." },
    { key: "coaching", title: "Coaching et accompagnement", price: "Sur devis", question: "J'aimerais être accompagné(e) sur ma réponse." },
    { key: "formation", title: "Formation : améliorer son offre pour gagner", detail: "Prise en charge OPCO possible", price: "Sur devis", question: "Je suis intéressé(e) par la formation pour mieux répondre aux marchés publics." },
  ],
  phone: "06 78 25 96 41",
  website: "https://www.ceresio.fr",
  commission: 10,
};

export const PARTNERS: Partner[] = [CERESIO];

export const LEAD_STATUS: Record<string, string> = {
  NOUVEAU: "Nouveau contact",
  EN_DISCUSSION: "En discussion",
  DEVIS: "Devis envoyé",
  CLIENT: "Client signé",
  PERDU: "Sans suite",
};

/** Message proposé à la personne : elle le relit et le complète avant envoi. */
export function partnerMessage(p: Partner, s: PartnerService | undefined, offerTitle: string | null): string {
  const lines = [
    `Bonjour ${p.person.split(" ")[0]},`,
    "",
    s ? s.question : "J'aimerais être accompagné(e) pour répondre à un marché public.",
    offerTitle ? `Il s'agit de l'offre : « ${offerTitle} ».` : "",
    "",
    "Pour que vous puissiez me répondre :",
    "- Date limite de dépôt : ",
    "- Ce que j'ai déjà préparé : ",
    "- Le meilleur moment pour vous appeler : ",
    "",
    "Merci,",
  ];
  return lines.filter((l, i) => l !== "" || lines[i - 1] !== "").join("\n");
}
