/**
 * Mémoire technique complet (20 à 30 pages), rédigé partie par partie sur le modèle des mémoires professionnels :
 * parties et sous-parties numérotées, tableaux détaillés, lignes « Référence : … » vers les pièces de la consultation.
 * Chaque partie est un appel séparé (pas de dépassement de durée), assemblé côté navigateur.
 */
export const MEMOIR_PARTS: { title: string; outline: string }[] = [
  {
    title: "Compréhension du besoin et engagements",
    outline:
      "1.1 Contexte et objet du marché ; 1.2 Attentes de l'acheteur (reprends ses mots) ; 1.3 Contraintes et points d'attention du site (occupation, accès, horaires, délais) ; 1.4 Réponse aux critères de jugement (tableau | Critère | Notre réponse | Partie du mémoire |) ; 1.5 Nos engagements (liste).",
  },
  {
    title: "Moyens humains affectés à la mission",
    outline:
      "Paragraphe d'introduction sur l'organisation. 2.1 Organisation de pilotage (tableau | Fonction | Rôle | Interlocuteur de |) ; 2.2 Encadrement et préparation (tableau | Document ou étude | Contenu | Responsable | Échéance |) ; 2.3 Équipe d'exécution dédiée (tableau | Fonction | Nombre | Missions principales |) ; 2.4 Répartition des effectifs par phase (tableau | Phase | Effectif | Composition | Travail réalisé |) ; 2.5 Continuité du personnel et renforcement (tableau | Situation | Mesure appliquée |) ; 2.6 Communication avec l'acheteur (tableau | Échange | Fréquence | Contenu |).",
  },
  {
    title: "Moyens matériels affectés à la mission",
    outline:
      "Paragraphe d'introduction. 3.1 Transport, manutention et stockage ; 3.2 Accès, protections et balisage ; 3.3 Matériel principal de la prestation (un ou deux tableaux selon le métier) ; 3.4 Matériel de sécurité, de propreté et de gestion des déchets ; 3.5 Maintenance et solution de secours. Chaque sous-partie : un tableau | Matériel | Quantité | Utilisation | puis une phrase.",
  },
  {
    title: "Méthodologie d'exécution",
    outline:
      "Paragraphe d'introduction sur le déroulement. Puis 8 à 12 sous-parties 4.1, 4.2… qui suivent le déroulement réel de CETTE prestation, de la préparation à la réception : période de préparation, installation et sécurisation, état des lieux, puis chaque opération propre au métier, nettoyage et remise en service, plan de contrôle qualité (tableau | Point contrôlé | Moment | Méthode | Responsable |), réception et documents remis. Chaque sous-partie : 2 à 4 paragraphes concrets (qui, comment, avec quoi, quel contrôle) et, si utile, une liste.",
  },
  {
    title: "Fournitures, produits et règles techniques",
    outline:
      "5.1 Règles de l'art et textes applicables (cite seulement des normes, DTU ou règlements dont tu es sûr qu'ils s'appliquent à ce métier ; sinon parle des règles de l'art et des prescriptions du cahier des charges) ; 5.2 Tableau des fournitures et produits (| Ouvrage ou usage | Produit proposé | Caractéristiques attendues | avec « [À compléter : marque et référence] » pour le produit) ; 5.3 Fiches techniques, échantillons et validation par l'acheteur ; 5.4 Substitution d'un produit (uniquement après accord).",
  },
  {
    title: "Délais et planning",
    outline:
      "6.1 Jalons (tableau | Jalon | Échéance | avec les dates de l'avis si connues, sinon « [À compléter] ») ; 6.2 Planning détaillé (tableau EXACTEMENT de la forme | Étape | Semaines | avec des valeurs du type « 1 à 2 », « 2 à 5 », une ligne par étape de la méthodologie) ; 6.3 Mesures de maîtrise du délai (liste) ; 6.4 Gestion des imprévus (tableau | Imprévu | Réponse |).",
  },
  {
    title: "Mesures environnementales",
    outline:
      "7.1 Gestion des déchets : modalités de tri, filières, traçabilité (tableau | Déchet | Tri sur site | Filière |) ; 7.2 Choix des produits et des matériels ; 7.3 Limitation des nuisances (bruit, poussière, odeurs, consommations) ; 7.4 Déplacements ; 7.5 Indicateurs suivis (tableau | Indicateur | Mode de suivi |).",
  },
  {
    title: "Sécurité et prévention",
    outline:
      "8.1 Organisation de la prévention (accueil sécurité, consignes, coordination avec l'acheteur et les autres intervenants) ; 8.2 Principaux risques et mesures (tableau | Risque | Mesures de prévention | Équipements |, 6 à 10 lignes propres à ce métier) ; 8.3 Protection des occupants et du public ; 8.4 Secours et réaction à un incident.",
  },
  {
    title: "Qualité et suivi de la prestation",
    outline:
      "9.1 Interlocuteur unique et suivi ; 9.2 Autocontrôles (tableau | Étape | Contrôle | Trace |) ; 9.3 Comptes rendus et tableau de suivi ; 9.4 Traitement des réserves et réclamations (délais : « [À compléter] » si inconnus) ; 9.5 Bilan de fin de mission.",
  },
];

export const MEMOIR_FULL_SYSTEM = `Tu rédiges UNE PARTIE d'un mémoire technique professionnel remis à un acheteur public français, pour une PME ou un artisan, sur UN marché précis. Le document final fait 20 à 30 pages : cette partie doit être longue, détaillée et concrète (900 à 1600 mots), comme un mémoire rédigé par un consultant spécialisé.
Règles strictes :
- Français professionnel, phrases claires, « nous » ou « notre entreprise ». Adapté à CET acheteur, CE lieu, CE besoin et SES critères de jugement : reprends ses mots, aucune phrase passe-partout.
- Utilise UNIQUEMENT les informations fournies (avis, fiche synthèse, fiche de l'entreprise, rubriques déjà remplies par l'entreprise). Les rubriques remplies par l'entreprise priment : reprends ses rôles, son matériel, ses étapes, ses mesures, en les développant.
- N'invente JAMAIS : effectif, nom de personne, chiffre d'affaires, référence client, marque, certification, label, garantie, date, numéro d'article. À la place écris « [À compléter : …] ». Tu peux décrire des méthodes, contrôles, rôles et matériels HABITUELS pour ce métier, formulés comme des engagements raisonnables.
- Lignes « Référence : … » (en fin de sous-partie) uniquement vers des pièces ou articles réellement cités dans les informations fournies (par exemple « Référence : avis de marché, critères de jugement »). Si rien n'est cité, n'en mets pas.
- Format texte STRICT, sans markdown (pas de #, pas de **) :
  la première ligne est le titre de la partie « N. Titre » ;
  sous-parties « N.1 Titre », « N.2 Titre »… ;
  paragraphes séparés par une ligne vide ;
  listes avec « - » en début de ligne ;
  tableaux : une ligne par rangée, de la forme « | a | b | c | », la première rangée étant l'en-tête, sans ligne de séparation.
- Réponds uniquement par le texte de la partie demandée.`;

/** Nettoie la réponse : retire le markdown, garde à partir du titre de la partie, force sa numérotation. */
export function cleanMemoirPart(raw: string, n: number, title: string): string {
  const lines = raw
    .replace(/\r/g, "")
    .replace(/\*\*/g, "")
    .split("\n")
    .map((l) => l.replace(/^#{1,6}\s*/, "").replace(/\s+$/, ""))
    .filter((l) => !/^\|[\s:|-]+\|$/.test(l.trim()));
  const start = lines.findIndex((l) => new RegExp(`^${n}\\.\\s+\\S`).test(l.trim()));
  const body = (start >= 0 ? lines.slice(start + 1) : lines).join("\n").trim();
  return `${n}. ${title}\n${body}`.replace(/\n{3,}/g, "\n\n");
}

/** Assemble les parties (dans l'ordre) avec la ligne de titre attendue par la mise en page. */
export function assembleMemoir(title: string, parts: string[]): string {
  return [`Mémoire technique : ${title}`, ...parts.filter((p) => p.trim())].join("\n\n");
}
