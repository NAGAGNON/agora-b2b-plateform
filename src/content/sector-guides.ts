/**
 * Repères éditoriaux par métier, affichés sur les pages « appels d'offres [métier] » :
 * qui achète, ce qui est souvent demandé, conseils pour répondre. Contenu général et prudent
 * (« souvent », « peut être demandé ») : les exigences exactes sont toujours dans l'avis de chaque marché.
 */
export type SectorGuide = {
  buyers: string;
  asked: string[];
  tips: string[];
  /** Textes officiels à consulter (règles du métier) */
  links?: { label: string; url: string }[];
};

export const SECTOR_GUIDES: Record<string, SectorGuide> = {
  "maintenance-industrielle": {
    buyers: "Hôpitaux, collectivités, régies d'eau et d'assainissement, universités, ports et établissements publics industriels.",
    asked: ["Références de contrats de maintenance similaires", "Habilitations du personnel (électrique, travail en hauteur)", "Délais d'intervention garantis", "Attestation d'assurance responsabilité civile"],
    tips: ["Mettez en avant votre délai d'intervention et votre astreinte.", "Les contrats sont souvent pluriannuels : un bon dossier rapporte plusieurs années."],
  },
  "fournitures-industrielles": {
    buyers: "Collectivités, centrales d'achat publiques (UGAP, RESAH), hôpitaux, armées et établissements publics.",
    asked: ["Catalogue et bordereau de prix", "Fiches techniques des produits", "Délais et conditions de livraison", "Échantillons parfois demandés"],
    tips: ["Beaucoup de marchés sont des accords-cadres à bons de commande : soignez le bordereau de prix.", "Les lots séparés permettent de répondre sur une partie seulement."],
  },
  "sous-traitance-industrielle": {
    buyers: "Industriels publics, armées, établissements de recherche, et grandes entreprises titulaires de marchés.",
    asked: ["Capacités de production et parc machines", "Certifications qualité (ISO 9001 souvent appréciée)", "Références de pièces ou séries similaires"],
    tips: ["Regardez aussi la page Sous-traitance : les titulaires de gros marchés cherchent des partenaires."],
  },
  informatique: {
    buyers: "Ministères, collectivités, hôpitaux, universités, et centrales d'achat comme l'UGAP.",
    asked: ["Références de projets similaires", "CV des intervenants", "Méthodologie de projet et planning", "Engagements de niveau de service (SLA)"],
    tips: ["Le mémoire technique pèse souvent plus que le prix : détaillez votre méthode.", "Répondez en groupement si un marché demande plusieurs compétences."],
  },
  cybersecurite: {
    buyers: "Ministères, collectivités, hôpitaux et opérateurs publics, de plus en plus exposés aux cyberattaques.",
    asked: ["Qualifications ou certifications de sécurité (par exemple PASSI ou ISO 27001, selon les marchés)", "Références et CV des auditeurs", "Engagement de confidentialité"],
    tips: ["Lisez bien les exigences de qualification : elles peuvent être éliminatoires."],
  },
  "services-aux-entreprises": {
    buyers: "Collectivités, administrations, bailleurs sociaux et établissements publics.",
    asked: ["Références de prestations similaires", "Moyens humains et matériels", "Attestations fiscales et sociales à jour"],
    tips: ["Les petits marchés (procédure adaptée) sont accessibles aux TPE : commencez par eux."],
  },
  "transport-logistique": {
    buyers: "Collectivités (transport scolaire, déménagements), hôpitaux (transport de produits de santé), armées et établissements publics.",
    asked: ["Licence de transport et capacité professionnelle", "Liste du parc de véhicules", "Références de prestations similaires", "Attestation d'assurance marchandises"],
    tips: ["Les marchés de transport scolaire et de déménagement sont souvent découpés en lots locaux, accessibles aux petites entreprises."],
  },
  "electricite-automatisme": {
    buyers: "Collectivités, bailleurs sociaux, hôpitaux, universités et régies.",
    asked: ["Qualification professionnelle (Qualifelec par exemple)", "Habilitations électriques du personnel", "Références de chantiers similaires"],
    tips: ["Visitez le site quand une visite est proposée : c'est souvent un critère, parfois obligatoire."],
  },
  energie: {
    buyers: "Collectivités, syndicats d'énergie, bailleurs sociaux et établissements publics engagés dans la rénovation énergétique.",
    asked: ["Qualification RGE selon les travaux", "Références de chantiers similaires", "Engagements de performance énergétique parfois demandés"],
    tips: ["La rénovation énergétique des bâtiments publics génère beaucoup de marchés : suivez les bailleurs sociaux de votre région."],
  },
  "batiment-technique": {
    buyers: "Collectivités, bailleurs sociaux, hôpitaux, établissements scolaires et universités.",
    asked: ["Qualification professionnelle (Qualibat, Qualifelec selon le métier)", "Attestation d'assurance décennale", "Références de chantiers similaires", "Planning d'intervention"],
    tips: ["Les marchés multi-techniques (chauffage, ventilation, plomberie) sont souvent en lots : répondez sur votre spécialité."],
  },
  "ingenierie-etudes": {
    buyers: "Collectivités, bailleurs sociaux, hôpitaux et services de l'État.",
    asked: ["Références d'études similaires", "CV et qualifications de l'équipe", "Note méthodologique détaillée"],
    tips: ["La note méthodologique fait la différence : montrez que vous avez compris le projet de l'acheteur."],
  },
  telecoms: {
    buyers: "Collectivités, syndicats numériques, hôpitaux et administrations.",
    asked: ["Références de déploiement ou de maintenance réseau", "Habilitations du personnel", "Engagements de délais de rétablissement"],
    tips: ["Les marchés de câblage de bâtiments publics sont souvent accessibles aux PME locales."],
  },
  "nettoyage-proprete": {
    buyers: "Collectivités, bailleurs sociaux, syndics publics, hôpitaux, établissements scolaires et administrations.",
    asked: ["Références de sites similaires", "Moyens humains et plannings d'intervention", "Produits utilisés (écolabels souvent appréciés)", "Attestations fiscales et sociales à jour"],
    tips: ["La visite des locaux permet de chiffrer juste : faites-la quand elle est proposée.", "Les marchés sont souvent découpés par site : répondez sur ceux proches de vous."],
  },
  "dechets-environnement": {
    buyers: "Collectivités, intercommunalités, syndicats de traitement des déchets et établissements publics.",
    asked: ["Autorisations et agréments de transport ou de traitement des déchets", "Moyens matériels", "Références similaires"],
    tips: ["Vérifiez les agréments demandés dès la lecture de l'annonce : ils sont souvent éliminatoires."],
  },
  "securite-surete": {
    buyers: "Collectivités, hôpitaux, universités, établissements culturels et organisateurs d'événements publics.",
    asked: ["Autorisation d'exercer délivrée par le CNAPS", "Cartes professionnelles des agents", "Références de sites similaires"],
    tips: ["L'autorisation CNAPS est obligatoire en sécurité privée : joignez-la systématiquement."],
  },
  formation: {
    buyers: "Régions, France Travail, collectivités, hôpitaux et administrations pour leurs agents.",
    asked: ["Certification Qualiopi (souvent exigée pour les fonds publics)", "Programme et moyens pédagogiques", "CV des formateurs"],
    tips: ["Détaillez le programme séance par séance et la façon dont vous évaluez les acquis."],
  },
  conseil: {
    buyers: "Collectivités, administrations, établissements publics et hôpitaux.",
    asked: ["Références de missions similaires", "CV des consultants", "Méthodologie et calendrier"],
    tips: ["Proposez un calendrier précis et des livrables concrets : c'est ce que l'acheteur compare."],
  },
  "travaux-btp": {
    buyers: "Communes, départements, régions, bailleurs sociaux, hôpitaux et établissements scolaires.",
    asked: ["Attestation d'assurance décennale", "Qualifications professionnelles (Qualibat par exemple)", "Références de chantiers similaires", "Mémoire technique et planning"],
    tips: ["Les marchés de travaux sont souvent découpés en lots par corps de métier : répondez sur le vôtre.", "Trop gros pour vous ? Proposez-vous en sous-traitance aux entreprises qui les remportent."],
  },
  "espaces-verts": {
    buyers: "Communes, intercommunalités, bailleurs sociaux et établissements publics.",
    asked: ["Références d'entretien de sites similaires", "Parc de matériel", "Méthodes respectueuses de l'environnement (zéro phyto souvent demandé)"],
    tips: ["Les contrats d'entretien reviennent chaque année : suivez les acheteurs de votre secteur."],
  },
  "assurances-finance": {
    buyers: "Collectivités, hôpitaux, bailleurs sociaux et établissements publics.",
    asked: ["Agréments et immatriculation (ORIAS pour les intermédiaires)", "Références de contrats publics", "Tableaux de garanties et de tarifs"],
    tips: ["Respectez exactement le cadre de réponse imposé : les offres sont comparées ligne à ligne."],
  },
  "communication-evenementiel": {
    buyers: "Collectivités, offices de tourisme, établissements culturels et administrations.",
    asked: ["Book et références", "Note d'intention créative", "Planning et budget détaillé"],
    tips: ["Une note d'intention courte et illustrée marque plus qu'un long dossier."],
  },
  "restauration-alimentation": {
    buyers: "Communes (cantines scolaires), hôpitaux, EHPAD, universités (CROUS) et administrations.",
    asked: ["Agrément sanitaire et plan de maîtrise sanitaire", "Part de produits durables et bio (loi EGalim)", "Références de restauration collective"],
    tips: ["Mettez en avant vos produits locaux et bio : la loi EGalim impose des objectifs aux cantines publiques."],
  },
};
