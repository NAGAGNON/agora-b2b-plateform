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

/** Ordres de grandeur observés en prospection B2B par e-mail (moyennes du marché, pas une promesse). */
export const TYPICAL_REPLY = { targeted: "1 à 3 %", untargeted: "moins de 1 %" } as const;
