/**
 * Conseils honnêtes au lancement d'une campagne de visibilité : viser les entreprises qui ACHÈTENT
 * le service du client (pas ses concurrents), un message avec une offre concrète, et des taux de
 * réponse habituels donnés comme ordres de grandeur, jamais comme une garantie.
 */
const BUYERS: Record<string, { sectors: string[]; who: string }> = {
  "nettoyage-proprete": { sectors: ["travaux-btp", "batiment-technique", "services-aux-entreprises", "restauration-alimentation"], who: "entreprises du bâtiment (fin de chantier), gestionnaires de locaux, bureaux, commerces et restaurants" },
  "securite-surete": { sectors: ["travaux-btp", "communication-evenementiel", "transport-logistique", "fournitures-industrielles"], who: "chantiers, organisateurs d'événements, entrepôts et sites industriels" },
  "travaux-btp": { sectors: ["ingenierie-etudes", "batiment-technique", "energie"], who: "bureaux d'études, entreprises générales et donneurs d'ordre du bâtiment" },
  "batiment-technique": { sectors: ["travaux-btp", "ingenierie-etudes", "energie"], who: "entreprises générales du bâtiment et bureaux d'études" },
  "electricite-automatisme": { sectors: ["maintenance-industrielle", "sous-traitance-industrielle", "travaux-btp", "energie"], who: "industriels, mainteneurs et entreprises du bâtiment" },
  "maintenance-industrielle": { sectors: ["sous-traitance-industrielle", "fournitures-industrielles", "energie", "transport-logistique"], who: "sites industriels, logisticiens et producteurs d'énergie" },
  "sous-traitance-industrielle": { sectors: ["maintenance-industrielle", "fournitures-industrielles", "energie"], who: "industriels et mainteneurs qui sous-traitent leur fabrication" },
  "transport-logistique": { sectors: ["fournitures-industrielles", "sous-traitance-industrielle", "restauration-alimentation", "travaux-btp"], who: "industriels, distributeurs et chantiers qui expédient ou se font livrer" },
  "informatique": { sectors: ["services-aux-entreprises", "conseil", "assurances-finance", "ingenierie-etudes"], who: "PME de services, cabinets et bureaux d'études" },
  "cybersecurite": { sectors: ["assurances-finance", "services-aux-entreprises", "conseil", "informatique"], who: "cabinets, entreprises financières et prestataires informatiques" },
  "communication-evenementiel": { sectors: ["services-aux-entreprises", "restauration-alimentation", "conseil", "formation"], who: "PME de services, commerces et organismes de formation" },
  "formation": { sectors: ["travaux-btp", "transport-logistique", "maintenance-industrielle", "securite-surete"], who: "entreprises qui doivent former leurs équipes (habilitations, CACES, sécurité)" },
  "espaces-verts": { sectors: ["travaux-btp", "batiment-technique", "services-aux-entreprises"], who: "entreprises du bâtiment, gestionnaires de sites et bureaux" },
};

export function buyerAdvice(ownSector: string | null | undefined) {
  return ownSector ? (BUYERS[ownSector] ?? null) : null;
}

/**
 * Réponses pour 1 000 entreprises contactées, toutes réponses confondues (vérifié le 25/12/2026) :
 * Belkins 0,45 % (belkins.io/blog/cold-email-response-rates), Hunter 4,5 % (hunter.io/the-state-of-cold-email).
 * Moyennes du marché : à présenter comme telles, jamais comme nos résultats.
 */
export const MARKET_REPLIES = { low: 5, high: 45, sources: "Belkins et Hunter, 2026" } as const;

/**
 * Annonce proposée au lancement d'une campagne, écrite pour donner envie de répondre : ce que fait
 * l'entreprise, où, ses preuves réelles et une invitation claire à répondre. Uniquement à partir de la
 * fiche (rien d'inventé : ni délai, ni prix, ni garantie). Le client la modifie librement.
 */
export function suggestedAd(p: {
  company: string;
  city: string | null;
  sectorLabel: string | null;
  tagline: string | null;
  description: string | null;
  skills: string[] | null;
  certifications: string[] | null;
  foundedYear: number | null;
  phone: string | null;
}) {
  const skills = (p.skills ?? []).map((s) => s.trim()).filter(Boolean).slice(0, 4);
  const where = p.city ? ` à ${p.city} et alentours` : "";
  const title = (p.tagline?.trim() || [p.sectorLabel, skills[0]].filter(Boolean).join(" : ") + (p.city ? ` à ${p.city}` : "")).slice(0, 90);
  const years = p.foundedYear && p.foundedYear > 1900 ? new Date().getFullYear() - p.foundedYear : 0;
  const firstSentences = (p.description ?? "").replace(/\s+/g, " ").trim().split(/(?<=[.!?])\s+/).slice(0, 2).join(" ");
  const parts = [
    skills.length ? `${p.company} intervient${where} pour : ${skills.join(", ")}.` : firstSentences || `${p.company} intervient${where}.`,
    skills.length && firstSentences ? firstSentences : "",
    years >= 2 ? `Plus de ${years} ans d'expérience.` : "",
    `Vous avez un besoin en ce moment ou à venir ? Répondez simplement à ce message${p.phone ? ` ou appelez-nous au ${p.phone}` : ""} : nous vous proposons une solution adaptée à votre situation.`,
  ];
  const points = [
    p.city ? `Intervention à ${p.city} et alentours` : "",
    ...(p.certifications ?? []).slice(0, 1).map((c) => `Certification : ${c}`),
    ...skills.slice(0, 2).map((s) => s.charAt(0).toUpperCase() + s.slice(1)),
  ].filter(Boolean).slice(0, 3).map((x) => x.slice(0, 80));
  return { title, text: parts.filter(Boolean).join(" ").slice(0, 800), points };
}
