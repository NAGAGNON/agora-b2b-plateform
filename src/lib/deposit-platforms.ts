/**
 * Guide de dépôt selon le site de l'acheteur (profil d'acheteur). Les noms exacts des boutons varient :
 * on donne le chemin habituel et on le dit (« en général »), sans promettre un intitulé précis.
 * Fonctions pures (testées).
 */
export type DepositPlatform = { key: string; name: string; account: string; find: string; deposit: string; tips: string[] };

const GENERIC: DepositPlatform = {
  key: "generic",
  name: "le site de dépôt de l'acheteur",
  account: "Créez un compte « entreprise » gratuit (adresse e-mail, SIRET, mot de passe). Validez-le avec le lien reçu par e-mail.",
  find: "Retrouvez la consultation : le lien LinkProB2B vous y amène directement. Sinon, cherchez-la avec sa référence ou son titre.",
  deposit: "Dans la consultation, cliquez sur le bouton de réponse (souvent « Déposer », « Répondre » ou « Remettre une offre »), ajoutez vos fichiers un par un, puis validez l'envoi.",
  tips: [],
};

const PLATFORMS: { match: RegExp; p: Omit<DepositPlatform, "tips"> & { tips?: string[] } }[] = [
  {
    match: /marches-publics\.gouv\.fr/,
    p: { key: "place", name: "PLACE (marches-publics.gouv.fr)", account: "Cliquez sur « Entreprise » puis « S'inscrire » : un compte gratuit, avec votre SIRET. Validez-le avec le lien reçu par e-mail.", find: "Ouvrez la consultation (le lien vous y amène) ; vous pouvez aussi la chercher avec sa référence.", deposit: "Dans la consultation, utilisez « Déposer une réponse » (ou « Répondre »), joignez vos fichiers, puis validez : vous recevez un accusé de réception par e-mail." },
  },
  {
    match: /marches-publics\.info|aws-france|achatpublic\.com/,
    p: { key: "aws", name: "AWS / achatpublic", account: "Créez votre compte entreprise gratuit (rubrique « Inscription » ou « Mon compte »), avec votre SIRET.", find: "Ouvrez la consultation par le lien, ou cherchez-la avec sa référence.", deposit: "Cliquez sur « Répondre » / « Déposer un pli », ajoutez la candidature puis l'offre, et validez. Gardez l'accusé de dépôt." },
  },
  {
    match: /e-marchespublics\.com|dematis/,
    p: { key: "dematis", name: "e-marchespublics (Dematis)", account: "Créez un compte entreprise gratuit (« Inscription »), avec votre SIRET et une adresse e-mail que vous consultez.", find: "Le lien ouvre la consultation. Téléchargez d'abord le dossier (DCE) : il faut souvent être connecté.", deposit: "Dans la consultation, cliquez sur le bouton de réponse électronique (« Déposer » / « Remettre une offre »), ajoutez vos fichiers, puis validez. Un accusé de réception vous est envoyé." },
  },
  {
    match: /maximilien\.fr/,
    p: { key: "maximilien", name: "Maximilien (Île-de-France)", account: "Créez un compte « Entreprise » gratuit sur Maximilien, avec votre SIRET.", find: "Ouvrez la consultation par le lien ou par sa référence.", deposit: "Utilisez « Déposer une réponse », joignez vos fichiers et validez. Gardez l'accusé de réception." },
  },
  {
    match: /megalis|marches\.megalis/,
    p: { key: "megalis", name: "Mégalis Bretagne", account: "Créez un compte entreprise gratuit, avec votre SIRET.", find: "Ouvrez la consultation par le lien ou par sa référence.", deposit: "Utilisez « Déposer une réponse », joignez vos fichiers et validez. Gardez l'accusé de réception." },
  },
  {
    match: /local-trust\.com/,
    p: { key: "localtrust", name: "Local Trust", account: "Créez un compte entreprise gratuit (« Inscription »), avec votre SIRET.", find: "Ouvrez la consultation par le lien.", deposit: "Cliquez sur « Répondre », ajoutez vos fichiers puis validez l'envoi. Gardez l'accusé de dépôt." },
  },
];

export function depositPlatform(url: string | null | undefined): DepositPlatform {
  if (!url) return GENERIC;
  let host = "";
  try {
    host = new URL(url).hostname.toLowerCase();
  } catch {
    return GENERIC;
  }
  const hit = PLATFORMS.find((x) => x.match.test(host));
  return hit ? { ...GENERIC, ...hit.p, tips: hit.p.tips ?? [] } : GENERIC;
}

/** Les pièces à préparer avant d'aller sur le site (pièces citées par l'annonce, sinon la liste habituelle). */
export function depositDocuments(fromBrief: string[] | null | undefined): string[] {
  const list = (fromBrief ?? []).map((s) => s.trim()).filter(Boolean);
  if (list.length) return list.slice(0, 10);
  return [
    "Formulaires de candidature DC1 et DC2, ou le DUME (souvent proposé en ligne sur le site)",
    "Extrait Kbis de moins de 3 mois et attestations d'assurance",
    "Votre mémoire technique (préparé à l'étape « Préparer votre offre »)",
    "Le document de prix rempli (bordereau, devis ou DPGF de l'acheteur)",
    "L'acte d'engagement, si l'acheteur le demande",
  ];
}
