/**
 * Guide de dépôt selon le site de l'acheteur (profil d'acheteur). Les noms exacts des boutons varient :
 * on donne le chemin habituel et on le dit (« en général »), sans promettre un intitulé précis.
 * Fonctions pures (testées).
 */
export type DepositPlatform = { key: string; name: string; account: string; find: string; deposit: string; dce?: string; tips: string[]; signup: string | null; shots?: { account?: { src: string; caption: string }; deposit?: { src: string; caption: string } } };

const GENERIC: DepositPlatform = {
  key: "generic",
  name: "le site de dépôt de l'acheteur",
  account: "Créez un compte « entreprise » gratuit (adresse e-mail, SIRET, mot de passe). Validez-le avec le lien reçu par e-mail.",
  find: "Retrouvez la consultation : le lien LinkProB2B vous y amène directement. Sinon, cherchez-la avec sa référence ou son titre.",
  deposit: "Dans la consultation, cliquez sur le bouton de réponse (souvent « Déposer », « Répondre » ou « Remettre une offre »), ajoutez vos fichiers un par un, puis validez l'envoi.",
  dce: "Si le lien ouvre l'annonce officielle (BOAMP, journal), cherchez dans l'annonce la ligne « Adresse du profil d'acheteur » ou « Accès aux documents de la consultation » et cliquez dessus. Sur le site de l'acheteur, ouvrez la consultation puis le bouton « Télécharger le dossier » (ou « DCE »). Vous recevez un fichier .zip : ouvrez-le, tous les modèles à remplir sont dedans.",
  tips: [],
  signup: null,
};

/** Page d'inscription « entreprise » de chaque site (vérifiée sur les sites). Sinon, la page d'accueil du site de l'acheteur. */
const ATEXO = "/index.php?page=Entreprise.EntrepriseHome&goto=%3Fpage%3DEntreprise.AccueilEntreprise";
function signupUrl(key: string, u: URL): string {
  switch (key) {
    case "place":
      return `https://www.marches-publics.gouv.fr${ATEXO}`;
    case "localtrust":
      return `${u.origin}${ATEXO}`;
    case "dematis":
      return `${u.origin}/pack/index/enregistremententreprise`;
    case "maximilien":
      return "https://marches.maximilien.fr/entreprise";
    case "megalis":
      return "https://marches.megalis.bretagne.bzh/entreprise";
    default:
      return u.origin;
  }
}

const PLATFORMS: { match: RegExp; p: Omit<DepositPlatform, "tips" | "signup"> & { tips?: string[] } }[] = [
  {
    match: /marches-publics\.gouv\.fr/,
    p: { key: "place", name: "PLACE (marches-publics.gouv.fr)", shots: { account: { src: "/guides/place-compte.webp", caption: "Sur PLACE : entrez votre SIREN et votre SIRET dans le cadre entouré, puis « OK »." } }, dce: "Connecté, ouvrez la consultation, puis cliquez sur « Télécharger le Dossier de consultation » (en bas de la page de la consultation). Choisissez « Dossier complet ». Vous recevez un fichier .zip : ouvrez-le, les modèles à remplir (prix, acte d'engagement) sont dedans.", account: "Cliquez sur « Entreprise » puis « S'inscrire » : un compte gratuit, avec votre SIRET. Validez-le avec le lien reçu par e-mail.", find: "Ouvrez la consultation (le lien vous y amène) ; vous pouvez aussi la chercher avec sa référence.", deposit: "Dans la consultation, utilisez « Déposer une réponse » (ou « Répondre »), joignez vos fichiers, puis validez : vous recevez un accusé de réception par e-mail." },
  },
  {
    match: /marches-publics\.info|aws-france|achatpublic\.com/,
    p: { key: "aws", name: "AWS / achatpublic", dce: "Dans la consultation, cliquez sur « Télécharger le DCE » (ou « Dossier de consultation »), identifiez-vous, puis enregistrez le fichier .zip : les modèles à remplir sont dedans.", account: "Créez votre compte entreprise gratuit (rubrique « Inscription » ou « Mon compte »), avec votre SIRET.", find: "Ouvrez la consultation par le lien, ou cherchez-la avec sa référence.", deposit: "Cliquez sur « Répondre » / « Déposer un pli », ajoutez la candidature puis l'offre, et validez. Gardez l'accusé de dépôt." },
  },
  {
    match: /e-marchespublics\.com|dematis/,
    p: { key: "dematis", name: "e-marchespublics (Dematis)", dce: "Dans la consultation, ouvrez l'onglet « DCE » (ou « Dossier »), connectez-vous, puis téléchargez le dossier complet (.zip) : les modèles à remplir sont dedans.", shots: { account: { src: "/guides/dematis-compte.webp", caption: "Sur e-marchespublics : cliquez sur « Créer un compte », dans la colonne de gauche." }, deposit: { src: "/guides/dematis-depot.webp", caption: "Dans la consultation, ouvrez l'onglet « depot » pour envoyer vos fichiers." } }, account: "Créez un compte entreprise gratuit (« Inscription »), avec votre SIRET et une adresse e-mail que vous consultez.", find: "Le lien ouvre la consultation. Téléchargez d'abord le dossier (DCE) : il faut souvent être connecté.", deposit: "Dans la consultation, cliquez sur le bouton de réponse électronique (« Déposer » / « Remettre une offre »), ajoutez vos fichiers, puis validez. Un accusé de réception vous est envoyé." },
  },
  {
    match: /maximilien\.fr/,
    p: { key: "maximilien", name: "Maximilien (Île-de-France)", dce: "Connecté, ouvrez la consultation puis « Télécharger le Dossier de consultation » (dossier complet, .zip) : les modèles à remplir sont dedans.", account: "Créez un compte « Entreprise » gratuit sur Maximilien, avec votre SIRET.", find: "Ouvrez la consultation par le lien ou par sa référence.", deposit: "Utilisez « Déposer une réponse », joignez vos fichiers et validez. Gardez l'accusé de réception." },
  },
  {
    match: /megalis|marches\.megalis/,
    p: { key: "megalis", name: "Mégalis Bretagne", dce: "Connecté, ouvrez la consultation puis « Télécharger le Dossier de consultation » (dossier complet, .zip) : les modèles à remplir sont dedans.", account: "Créez un compte entreprise gratuit, avec votre SIRET.", find: "Ouvrez la consultation par le lien ou par sa référence.", deposit: "Utilisez « Déposer une réponse », joignez vos fichiers et validez. Gardez l'accusé de réception." },
  },
  {
    match: /local-trust\.com/,
    p: { key: "localtrust", name: "Local Trust", dce: "Connecté, ouvrez la consultation puis « Télécharger le Dossier de consultation » (dossier complet, .zip) : les modèles à remplir sont dedans.", shots: { account: { src: "/guides/localtrust-compte.webp", caption: "Sur Local Trust : entrez votre SIREN et votre SIRET dans le cadre entouré, puis « OK »." } }, account: "Créez un compte entreprise gratuit (« Inscription »), avec votre SIRET.", find: "Ouvrez la consultation par le lien.", deposit: "Cliquez sur « Répondre », ajoutez vos fichiers puis validez l'envoi. Gardez l'accusé de dépôt." },
  },
];

export function depositPlatform(url: string | null | undefined): DepositPlatform {
  if (!url) return GENERIC;
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return GENERIC;
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") return GENERIC;
  const host = u.hostname.toLowerCase();
  const hit = PLATFORMS.find((x) => x.match.test(host));
  const p = hit ? { ...GENERIC, ...hit.p, tips: hit.p.tips ?? [] } : GENERIC;
  return { ...p, signup: signupUrl(p.key, u) };
}

export type DepositDoc = { name: string; what: string; action?: "dc1" | "dc2" | "memoir" | "dce" | "refs" | "delegation" | "ae" | "quote" | "staff" | "equipment" | "turnover"; link?: { href: string; label: string } };

/** Explication simple de chaque pièce courante (reconnue par mots-clés). */
/**
 * Les formulaires officiels qui bloquent le plus (DC1, DC2, acte d'engagement) : à quoi ils servent et ce
 * qu'il faut faire, en 3 étapes simples. Affiché quand la personne répond « Non, je ne l'ai pas ».
 */
export const FORM_GUIDE: Partial<Record<NonNullable<DepositDoc["action"]>, { why: string; steps: string[] }>> = {
  dc1: {
    why: "C'est la lettre qui dit à l'acheteur « mon entreprise se porte candidate ». Elle donne votre identité, le marché (et les lots) visés, et vous y déclarez sur l'honneur ne pas être interdit de marchés publics.",
    steps: [
      "On reprend automatiquement votre nom, votre SIRET et votre adresse depuis votre fiche entreprise.",
      "Vous cochez les lots auxquels vous répondez et vous vérifiez la personne qui signe.",
      "Vous signez (signature dessinée ou initiales) et vous téléchargez le PDF, prêt à joindre.",
    ],
  },
  dc2: {
    why: "C'est la présentation de votre entreprise : forme juridique, chiffre d'affaires, effectif et principales références. L'acheteur s'en sert pour vérifier que vous avez la capacité de faire le travail.",
    steps: [
      "On pré-remplit tout ce qui est déjà sur votre fiche entreprise.",
      "Vous complétez ce qui manque : chiffre d'affaires des derniers exercices, effectif, assurances. Une jeune entreprise peut indiquer « création récente ».",
      "Vous vérifiez et vous téléchargez le PDF.",
    ],
  },
  ae: {
    why: "L'acte d'engagement, c'est le contrat : vous y écrivez votre prix et vous signez. S'il vous choisit, l'acheteur le signe à son tour et le marché commence. Sans lui, votre offre ne peut pas être retenue.",
    steps: [
      "Regardez d'abord dans le dossier de l'acheteur s'il fournit son propre modèle (souvent nommé « AE » ou « ATTRI1 ») : si oui, c'est celui-là qu'il faut remplir.",
      "Sinon, on prépare le vôtre ici : il reprend les rubriques du formulaire officiel et vos informations sont déjà remplies.",
      "Vous reportez votre prix total (le même que dans votre devis ou votre tableau de prix), vous signez et vous téléchargez.",
    ],
  },
};
const EXPLAIN: { match: RegExp; what: string; action?: DepositDoc["action"]; link?: DepositDoc["link"] }[] = [
  { match: /pouvoir|habilitation|délégation|delegation/i, what: "Utile seulement si la personne qui signe n'est pas le représentant légal (gérant, président) : ce document prouve qu'elle a le droit d'engager l'entreprise. Remplissez-le ici, il est signé par les deux personnes.", action: "delegation" },
  { match: /effectif|personnel employ|nombre de (personnes|salariés)|moyens humains/i, what: "Le nombre de personnes que vous employez (en moyenne, sur les dernières années). Remplissez-le ici en 1 minute, nous le mettons en page.", action: "staff" },
  { match: /matériel|materiel|machines?|outillage|équipements?|moyens (techniques|matériels)/i, what: "La liste du matériel, des machines et des outils dont vous disposez pour ce marché. Remplissez-la ici, nous la mettons en page.", action: "equipment" },
  { match: /chiffre d.affaires|\bca\b.*exercices|capacité(s)? financière/i, what: "Votre chiffre d'affaires hors taxe sur les 3 derniers exercices. Remplissez-le ici, nous le mettons en page.", action: "turnover" },
  { match: /\bdc ?1\b|lettre de candidature/i, what: "La lettre qui dit « je candidate ». Nous la pré-remplissons avec votre fiche entreprise : il reste à signer.", action: "dc1" },
  { match: /\bdc ?2\b|déclaration du candidat/i, what: "Votre carte d'identité d'entreprise : chiffre d'affaires, effectifs, références. Pré-remplie par nous, à compléter.", action: "dc2" },
  { match: /dume/i, what: "La version européenne du DC1 + DC2, à remplir en ligne sur le site de dépôt. Vos informations sont les mêmes : remplissez-les ici une fois, puis recopiez-les.", action: "dc1" },
  { match: /kbis|extrait/i, what: "Preuve que votre entreprise existe. À télécharger sur infogreffe.fr (ou monidenum.fr), moins de 3 mois.", link: { href: "https://www.infogreffe.fr", label: "Obtenir mon Kbis" } },
  { match: /urssaf|vigilance|social/i, what: "Attestation que vous êtes à jour de vos cotisations. À télécharger dans votre espace URSSAF.", link: { href: "https://www.urssaf.fr", label: "Aller sur urssaf.fr" } },
  { match: /fiscal|impôt|impot/i, what: "Attestation que vous êtes à jour de vos impôts. À télécharger dans votre espace professionnel impots.gouv.fr.", link: { href: "https://www.impots.gouv.fr/professionnel", label: "Aller sur impots.gouv.fr" } },
  { match: /assurance|rc pro|décennale|decennale/i, what: "Attestation de votre assureur pour l'année en cours. Demandez-la par e-mail à votre assureur." },
  { match: /mémoire|memoire|technique/i, what: "Votre réponse détaillée : comment vous ferez le travail. Nous vous aidons à le rédiger, partie par partie.", action: "memoir" },
  { match: /prestations|principaux (services|travaux)|références?|reference/i, what: "La liste de vos principales prestations des 3 dernières années : montant, date et client. Votre déclaration suffit ; les attestations de vos clients sont un plus. Remplissez-la ici, nous la mettons en page.", action: "refs" },
  { match: /acte d.engagement|\bae\b|atti/i, what: "Le contrat que vous signez avec votre prix. Si l'acheteur fournit son modèle dans son dossier (souvent nommé « AE » ou « ATTRI1 »), c'est celui-là qu'il faut remplir : reportez-y votre prix total et vos coordonnées, puis signez. S'il n'en fournit pas mais que le règlement en demande un, remplissez le nôtre ici : il reprend les rubriques du formulaire officiel ATTRI1. Pour les petits marchés, un devis signé suffit souvent.", action: "ae" },
  { match: /bpu|dpgf|dqe|bordereau|prix|devis/i, what: "Votre prix. Si l'acheteur fournit son tableau dans son dossier (souvent un fichier Excel nommé « BPU », « DPGF » ou « DQE »), il faut utiliser ce fichier-là sans changer sa forme : remplissez toutes les lignes (prix hors taxe) et vérifiez le total. S'il n'y a pas de tableau (fréquent pour les petits marchés), faites votre devis ici : une ligne par prestation, les totaux sont calculés, vous signez et téléchargez.", action: "quote" },
  { match: /excel|tableau|dossier|dce|cctp|ccap|annexe|formulaire de l.acheteur|cadre de réponse/i, what: "Un document fourni par l'acheteur dans son dossier (DCE), à télécharger sur son site, à remplir puis à joindre.", action: "dce" },
  { match: /rib/i, what: "Le relevé d'identité bancaire de l'entreprise." },
];

export function explainDoc(name: string): DepositDoc {
  const hit = EXPLAIN.find((e) => e.match.test(name));
  return { name, what: hit?.what ?? "Demandé par l'acheteur : le détail est dans son règlement de la consultation (dans le DCE).", action: hit?.action, link: hit?.link };
}

/** Les pièces à préparer avant d'aller sur le site (pièces citées par l'annonce, sinon la liste habituelle), expliquées. */
export function depositDocuments(fromBrief: string[] | null | undefined, needsDelegation = false): DepositDoc[] {
  const list = (fromBrief ?? []).map((s) => s.trim()).filter(Boolean).slice(0, 10);
  const names = list.length
    ? list
    : ["Lettre de candidature (DC1)", "Présentation de votre entreprise (DC2)", "Extrait Kbis", "Attestation d'assurance", "Mémoire technique", "Votre prix (bordereau ou devis de l'acheteur)", "Acte d'engagement"];
  const docs = names.map(explainDoc);
  // DC1 / DC2 proposés (souvent demandés sans être cités dans l'avis), sauf si l'acheteur demande le DUME qui les remplace.
  if (!docs.some((d) => /dume/i.test(d.name)))
    for (const [n, a] of [["Lettre de candidature (DC1)", "dc1"], ["Présentation de votre entreprise (DC2)", "dc2"]] as const)
    if (!docs.some((d) => d.action === a)) docs.unshift(explainDoc(n));
  if (needsDelegation && !docs.some((d) => d.action === "delegation")) docs.push(explainDoc("Délégation de pouvoir de signature"));
  return docs;
}
