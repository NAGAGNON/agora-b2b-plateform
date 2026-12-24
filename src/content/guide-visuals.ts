/** Présentation des guides : rubrique, photo (licence libre) et « L'essentiel » en trois phrases tirées du texte. */
export const GUIDE_CATEGORIES = ["Trouver des offres", "Répondre et gagner", "Travailler à plusieurs", "Comparer les outils", "Publier un besoin"] as const;
export type GuideCategory = (typeof GUIDE_CATEGORIES)[number];

const P = "/images/illustrations";
const M = "/images/metiers";
const S = "/images/secteurs";

export const GUIDE_VISUALS: Record<string, { category: GuideCategory; image: string; points: [string, string, string] }> = {
  "ou-trouver-des-appels-d-offres": {
    category: "Trouver des offres",
    image: `${P}/ordinateurs.webp`,
    points: ["Quatre sources à connaître : BOAMP, TED, sites des acheteurs et journaux d'annonces légales.", "Les petits marchés sont souvent publiés seulement sur le site de l'acheteur.", "Une alerte par métier et par zone vous évite de tout consulter chaque jour."],
  },
  "appels-d-offres-gratuits": {
    category: "Trouver des offres",
    image: `${P}/gratte-ciel.webp`,
    points: ["Les annonces de marchés publics sont gratuites pour tous.", "Le BOAMP et TED sont les sources officielles.", "Les services payants servent à trier, expliquer et répondre plus vite."],
  },
  "appels-d-offres-nettoyage": {
    category: "Trouver des offres",
    image: `${M}/nettoyage-proprete.webp`,
    points: ["Ces marchés reviennent régulièrement, souvent tous les 1 à 4 ans.", "Votre méthode et vos équipes comptent, pas seulement le prix.", "Vérifiez si vous devez reprendre le personnel déjà en place."],
  },
  "opportunites-externes-et-marches-publics": {
    category: "Trouver des offres",
    image: `${S}/conseil-services.webp`,
    points: ["Besoin publié sur LinkProB2B : vous répondez sur la plateforme.", "Opportunité externe : vous répondez sur le site d'origine.", "La date limite se vérifie toujours sur la source officielle."],
  },
  "repondre-appel-d-offres-artisan": {
    category: "Répondre et gagner",
    image: `${M}/travaux-btp.webp`,
    points: ["Même seul, vous pouvez répondre à une seule partie du marché : un lot.", "Le dossier se télécharge gratuitement sur le site de l'acheteur.", "Une offre déposée en retard n'est pas lue."],
  },
  "appels-d-offres-micro-entreprise": {
    category: "Répondre et gagner",
    image: `${P}/plans.webp`,
    points: ["La loi n'exige aucune taille minimale.", "Visez d'abord les petits marchés et les lots proches de chez vous.", "Préparez vos documents une fois pour toutes."],
  },
  "dc1-dc2-acte-d-engagement": {
    category: "Répondre et gagner",
    image: `${P}/accord.webp`,
    points: ["Le DC1 dit qui candidate.", "Le DC2 présente votre entreprise et ses moyens.", "L'acte d'engagement vous engage sur votre offre et votre prix."],
  },
  "mots-des-marches-publics": {
    category: "Répondre et gagner",
    image: `${S}/autres.webp`,
    points: ["Le règlement fixe les règles, le cahier des charges décrit le travail.", "Le DUME, ou le DC1 et le DC2, présentent votre candidature.", "Le mémoire technique explique comment vous ferez le travail."],
  },
  "repondre-a-une-consultation": {
    category: "Répondre et gagner",
    image: `${P}/poignee-de-main.webp`,
    points: ["Vérifiez d'abord que le besoin est dans votre métier et votre zone.", "Répondez point par point aux critères annoncés.", "Restez joignable après l'envoi."],
  },
  "sous-traitance-marches-publics": {
    category: "Travailler à plusieurs",
    image: `${S}/btp.webp`,
    points: ["Les avis d'attribution donnent le nom des entreprises gagnantes.", "Contactez-les juste après l'attribution.", "Au-delà de 600 € TTC, le sous-traitant accepté est payé directement par l'acheteur."],
  },
  "trouver-un-sous-traitant-ou-un-partenaire": {
    category: "Travailler à plusieurs",
    image: `${P}/equipe.webp`,
    points: ["En groupement, vous répondez ensemble au même marché.", "En sous-traitance, vous répondez seul et confiez une partie du travail.", "Mettez toujours par écrit qui fait quoi."],
  },
  "annoncer-ses-disponibilites": {
    category: "Travailler à plusieurs",
    image: `${M}/transport-logistique.webp`,
    points: ["Vous dites ce que vous pouvez faire, où et quand.", "C'est gratuit et en ligne pour 60 jours.", "Les entreprises intéressées vous écrivent par la messagerie."],
  },
  "comparatif-sites-appels-d-offres": {
    category: "Comparer les outils",
    image: `${P}/tableau-de-bord.webp`,
    points: ["Le BOAMP et France Marchés sont gratuits.", "LinkProB2B sert surtout à comprendre l'offre et à préparer le dossier.", "Utiliser deux services est souvent le meilleur choix."],
  },
  "alternative-france-marches": {
    category: "Comparer les outils",
    image: `${P}/reunion.webp`,
    points: ["France Marchés est gratuit et reprend plus de sources que nous.", "LinkProB2B vous guide dans la candidature, pièce par pièce.", "Les deux se complètent très bien."],
  },
  "alternative-doubletrade": {
    category: "Comparer les outils",
    image: `${P}/bureau.webp`,
    points: ["Doubletrade s'adresse aux PME et aux grands groupes.", "Son prix n'est pas affiché : il faut le demander.", "LinkProB2B s'essaie gratuitement, sans rendez-vous."],
  },
  "rediger-un-cahier-des-charges": {
    category: "Publier un besoin",
    image: `${P}/bureau.webp`,
    points: ["Dites ce qui est inclus et ce qui ne l'est pas.", "Annoncez vos critères de choix et leur poids.", "Plans, photos et budget indicatif évitent beaucoup de questions."],
  },
  "choisir-un-prestataire-de-maintenance": {
    category: "Publier un besoin",
    image: `${S}/industrie.webp`,
    points: ["Choisissez d'abord le type de contrat : préventif, à la demande ou avec astreinte.", "Vérifiez les habilitations, les assurances et les références.", "Comparez les offres à périmètre identique."],
  },
};
