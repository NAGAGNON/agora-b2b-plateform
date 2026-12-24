import type { Guide } from "@/content/guides";

/**
 * Comparatifs du mardi et du jeudi : une page par choix que se pose une petite entreprise.
 * Chaque règle citée vient d'une page officielle (liens en bas de page), relue à la date « updated ».
 * La page n'existe nulle part sur le site avant « publishOn » (jour de Paris).
 */
const UPDATED = "24 décembre 2026";
const NOTE = "Les règles des marchés publics changent régulièrement. En cas de doute, le règlement de la consultation et les pages officielles citées ici font foi. Si vous voyez une erreur, dites-le-nous et nous la corrigeons.";

const SP = "https://entreprendre.service-public.gouv.fr";
const SOURCES = {
  gme: { label: "Service Public : groupement et sous-traitance", url: `${SP}/vosdroits/F32137` },
  concourir: { label: "Service Public : concourir aux marchés publics", url: `${SP}/vosdroits/F36246` },
  paiement: { label: "Service Public : paiement d'un marché public", url: `${SP}/vosdroits/F23386` },
  b2b: { label: "Service Public : délais de paiement entre professionnels", url: `${SP}/vosdroits/F23211` },
  offre: { label: "Service Public : préparer le dossier d'offre", url: `${SP}/vosdroits/F32154` },
  seuils: { label: "Service Public : seuils des marchés publics 2026", url: `${SP}/actualites/A18673` },
  candidature: { label: "Justice.fr : préparer le dossier de candidature", url: "https://www.justice.fr/fiche/repondre-marche-preparer-dossier-candidature" },
  dume: { label: "Collectivités locales : le DUME", url: "https://www.collectivites-locales.gouv.fr/commande-publique/le-document-unique-de-marche-europeen-dume" },
  boamp: { label: "BOAMP : service d'alerte", url: "https://www.boamp.fr/pages/entreprise-service-dalerte/" },
  ted: { label: "Commission européenne : TED", url: "https://single-market-economy.ec.europa.eu/single-market/public-procurement/digital-procurement/tenders-electronic-daily_en" },
  place: { label: "PLACE", url: "https://www.marches-publics.gouv.fr/entreprise" },
  maximilien: { label: "Maximilien", url: "https://marches.maximilien.fr/entreprise" },
  megalis: { label: "Mégalis Bretagne", url: "https://marches.megalis.bretagne.bzh/entreprise" },
  aws: { label: "AW Solutions (marches-publics.info)", url: "https://www.marches-publics.info/" },
  loi2026: { label: "Marche-public.fr : loi du 26 mai 2026", url: "https://www.marche-public.fr/contrats-publics/loi-2026-403-sve.htm" },
  appel: { label: "Code de la commande publique, article L2124-2", url: "https://www.code-commande-publique.com/appel-doffres-ouvert-restreint-l2124-2/article-l2124-2/" },
  mapaNego: { label: "Code de la commande publique, article R2123-5", url: "https://www.code-commande-publique.com/article-r2123-5/" },
  delai: { label: "Code de la commande publique, article R2161-3", url: "https://www.code-commande-publique.com/article-r2161-3/" },
  cadreDuree: { label: "Code de la commande publique, article L2125-1", url: "https://www.code-commande-publique.com/article-l2125-1" },
  cadreBons: { label: "Code de la commande publique, article R2162-2", url: "https://www.marche-public.fr/ccp/R2162-02-accord-cadre-fixe-stipulations-contractuelles.htm" },
  cadre: { label: "Marche-public.fr : l'accord-cadre", url: "https://www.marche-public.fr/Marches-publics/Definitions/Entrees/Accord-cadre.htm" },
};

const FIRST = "Ce que vous comparez";

export const WEEKLY_COMPARISONS: (Guide & { publishOn: string })[] = [
  {
    slug: "sous-traitance-ou-groupement",
    publishOn: "2026-12-29",
    title: "Sous-traitance ou groupement : que choisir pour un marché public ?",
    description: "Le marché est trop gros pour vous seul ? Vous pouvez répondre à plusieurs ou travailler pour l'entreprise qui l'a gagné. Voici ce que cela change pour vous.",
    audience: "Fournisseurs",
    updated: UPDATED,
    note: NOTE,
    table: {
      caption: "Sous-traitance et groupement comparés",
      head: [FIRST, "Sous-traitance", "Groupement"],
      rows: [
        ["Qui signe avec l'acheteur", "L'entreprise qui a gagné, pas vous", "Toutes les entreprises du groupement"],
        ["Votre responsabilité", "Envers l'entreprise qui vous emploie", "Envers l'acheteur, pour votre part ou pour tout le marché selon la forme choisie"],
        ["Qui vous paie", "L'acheteur, directement, si vous êtes accepté et à partir de 600 € TTC", "L'acheteur"],
        ["Papiers à fournir", "Un DC4 signé par l'entreprise, vous et l'acheteur", "Un DC1 commun et un DC2 par entreprise, ou un DUME chacune"],
        ["Quand se décider", "Avant le dépôt ou pendant le chantier", "En principe avant le dépôt"],
        ["Marchés de simple fourniture", "Impossible, sauf pour la pose ou l'installation", "Possible"],
      ],
    },
    sections: [
      {
        heading: "Choisissez la sous-traitance si",
        bullets: [
          "Vous débutez et vous n'avez pas encore de références dans le public.",
          "Vous voulez faire votre métier sans monter un dossier complet.",
          "Le marché est déjà attribué : il n'est pas trop tard pour proposer vos services à l'entreprise gagnante.",
        ],
      },
      {
        heading: "Choisissez le groupement si",
        bullets: [
          "Vous connaissez déjà une ou deux entreprises fiables, dans des métiers qui complètent le vôtre.",
          "Vous voulez être titulaire du marché et parler directement à l'acheteur.",
          "Il vous manque une compétence, une certification ou des bras pour répondre seul.",
        ],
      },
      {
        heading: "Conjoint ou solidaire : la question à poser avant de signer",
        bullets: [
          "Groupement conjoint : chacun répond seulement de sa part du travail.",
          "Groupement solidaire : chacun peut avoir à répondre de tout le marché, même s'il n'en fait qu'une petite partie.",
          "Conjoint avec mandataire solidaire : chacun répond de sa part, et l'entreprise qui mène le groupe répond pour les autres. C'est une forme très courante.",
        ],
      },
      {
        heading: "Dans les deux cas, mettez tout par écrit",
        paragraphs: [
          "Qui fait quoi, à quel prix, à quelle date, et que se passe-t-il si l'un de vous s'arrête ? En groupement, cela s'appelle une convention. En sous-traitance, c'est votre contrat avec l'entreprise titulaire. Une page claire évite la plupart des disputes.",
        ],
      },
    ],
    faq: [
      { question: "Peut-on sous-traiter tout un marché public ?", answer: "Non. L'entreprise qui a gagné peut confier une partie du travail, jamais la totalité." },
      { question: "Combien de temps l'acheteur a-t-il pour accepter un sous-traitant ?", answer: "Si la demande est faite pendant le marché, son silence pendant 21 jours après réception des documents vaut acceptation." },
      { question: "Un sous-traitant peut-il recevoir une avance ?", answer: "Oui, s'il est payé directement par l'acheteur. L'avance est obligatoire quand le marché dépasse 50 000 € HT et dure plus de 2 mois." },
    ],
    sources: [SOURCES.gme, SOURCES.concourir],
    related: [
      { href: "/ressources/sous-traitance-marches-publics", label: "Devenir sous-traitant sur un marché public" },
      { href: "/ressources/trouver-un-sous-traitant-ou-un-partenaire", label: "Trouver un partenaire" },
      { href: "/sous-traitance", label: "Les entreprises qui viennent de gagner des marchés" },
    ],
  },
  {
    slug: "boamp-ou-ted",
    publishOn: "2026-12-31",
    title: "BOAMP ou TED : où chercher vos marchés publics ?",
    description: "Le BOAMP est français, TED est européen. L'un convient mieux aux petites entreprises, l'autre aux gros marchés. Comment choisir, et quand regarder les deux.",
    audience: "Fournisseurs",
    updated: UPDATED,
    note: NOTE,
    table: {
      caption: "BOAMP et TED comparés",
      head: [FIRST, "BOAMP", "TED"],
      rows: [
        ["De quoi s'agit-il", "Le bulletin officiel des marchés publics français", "Le supplément au Journal officiel de l'Union européenne"],
        ["Prix", "Gratuit", "Gratuit"],
        ["Pays couverts", "La France", "Toute l'Union européenne"],
        ["Taille des marchés", "Des marchés moyens et gros", "Surtout les gros marchés, au-dessus des seuils européens"],
        ["Recevoir les annonces", "Jusqu'à 10 alertes, chaque jour", "Recherche par pays et par secteur"],
        ["Pour qui", "Artisans, TPE et PME", "Entreprises qui peuvent porter un gros marché ou travailler hors de France"],
      ],
    },
    sections: [
      {
        heading: "Ce que la loi oblige à publier",
        bullets: [
          "Au-dessus des seuils européens, l'annonce paraît au BOAMP et dans TED.",
          "À partir de 90 000 € HT, un marché de fournitures ou de services paraît au BOAMP ou dans un journal d'annonces légales.",
          "En dessous, l'acheteur choisit : son propre site, un journal local ou le BOAMP.",
        ],
      },
      {
        heading: "Commencez par le BOAMP si",
        bullets: [
          "Vous travaillez dans votre département ou votre région.",
          "Vous cherchez un marché à votre taille, ou un lot dans un marché plus grand.",
          "Vous répondez pour la première fois.",
        ],
      },
      {
        heading: "Regardez aussi TED si",
        bullets: [
          "Vous avez déjà des références solides et des équipes disponibles.",
          "Vous vendez un produit ou un service rare, qui peut intéresser un acheteur loin de chez vous.",
          "Vous voulez repérer les gros marchés pour proposer votre aide aux entreprises qui les gagnent.",
        ],
      },
      {
        heading: "Ce que les deux ne montrent pas",
        paragraphs: [
          "Les petits marchés restent souvent sur le site de l'acheteur, par exemple celui de votre mairie ou de votre communauté de communes. Repérez les cinq ou six acheteurs proches de chez vous et regardez leur site une fois par semaine.",
          "Sur LinkProB2B, les annonces du BOAMP et de TED sont réunies au même endroit, triées par métier et par département.",
        ],
      },
    ],
    faq: [
      { question: "Faut-il payer pour consulter le BOAMP ou TED ?", answer: "Non. Les deux sites sont officiels et gratuits." },
      { question: "La même annonce peut-elle paraître sur les deux ?", answer: "Oui. C'est même la règle pour les marchés qui dépassent les seuils européens." },
      { question: "Peut-on répondre depuis le BOAMP ou TED ?", answer: "Non. Ces sites publient les annonces. La réponse se dépose sur la plateforme de l'acheteur, indiquée dans l'annonce." },
    ],
    sources: [SOURCES.concourir, SOURCES.seuils, SOURCES.boamp, SOURCES.ted],
    related: [
      { href: "/ressources/ou-trouver-des-appels-d-offres", label: "Où trouver des appels d'offres" },
      { href: "/ressources/comparatif-sites-appels-d-offres", label: "Comparatif des sites d'appels d'offres" },
      { href: "/opportunites", label: "Les offres ouvertes en ce moment" },
    ],
  },
  {
    slug: "dume-ou-dc1-dc2",
    publishOn: "2027-01-05",
    title: "DUME ou DC1 et DC2 : quel formulaire choisir ?",
    description: "Pour présenter votre entreprise à un acheteur public, vous avez deux solutions. Ce qu'elles demandent, ce qui va le plus vite et quand vous n'avez pas le choix.",
    audience: "Fournisseurs",
    updated: UPDATED,
    note: NOTE,
    table: {
      caption: "DUME et formulaires DC1, DC2 comparés",
      head: [FIRST, "DUME", "DC1 et DC2"],
      rows: [
        ["À quoi ça sert", "Présenter votre candidature en une seule déclaration", "Présenter votre candidature en deux formulaires"],
        ["Comment on le remplit", "En ligne, avec votre numéro SIRET", "Dans un fichier à télécharger, puis à joindre au dossier"],
        ["Peut-on le réutiliser", "Oui, vous repartez d'un DUME déjà rempli", "Oui, en gardant votre fichier et en le mettant à jour"],
        ["Pays", "Toute l'Union européenne", "La France"],
        ["L'acheteur peut-il le refuser", "Non, il doit accepter un DUME électronique", "Seulement s'il exige un DUME dans son règlement"],
        ["En groupement", "Un DUME par entreprise", "Un DC1 commun et un DC2 par entreprise"],
      ],
    },
    sections: [
      {
        heading: "Lisez d'abord le règlement",
        paragraphs: ["Le règlement de la consultation dit ce que l'acheteur attend. S'il demande un DUME, faites un DUME. S'il laisse le choix, les deux solutions se valent : aucune ne rapporte de points en plus."],
      },
      {
        heading: "Prenez le DUME si",
        bullets: ["Vous répondez souvent et vous voulez éviter de tout ressaisir.", "La plateforme de l'acheteur le propose directement au moment du dépôt.", "Vous visez aussi des marchés dans d'autres pays européens."],
      },
      {
        heading: "Prenez le DC1 et le DC2 si",
        bullets: ["C'est votre première réponse et vous préférez un document que vous pouvez relire tranquillement.", "Le dossier de l'acheteur contient déjà ces formulaires.", "Vous répondez avec d'autres entreprises et vous voulez voir tout le groupement sur une page."],
      },
      {
        heading: "Les erreurs à éviter",
        bullets: [
          "Envoyer un DUME et un DC1 qui ne disent pas la même chose.",
          "Laisser un vieux chiffre d'affaires dans un formulaire réutilisé.",
          "Oublier le numéro du lot auquel vous répondez.",
          "Envoyer seulement un PDF du DUME : c'est le fichier électronique au format XML qui compte.",
        ],
      },
    ],
    faq: [
      { question: "Le DC1 et le DC2 sont-ils obligatoires ?", answer: "Non. Vous pouvez présenter votre candidature avec un DUME ou avec ces formulaires, sauf si le règlement impose le DUME." },
      { question: "Où remplir un DUME gratuitement ?", answer: "Sur le service officiel DUME de Chorus Pro, ou directement sur la plateforme de l'acheteur quand elle le propose." },
      { question: "Et le DC4 ?", answer: "Il sert à déclarer un sous-traitant. Vous n'en avez besoin que si vous confiez une partie du travail à une autre entreprise." },
    ],
    sources: [SOURCES.dume, SOURCES.candidature, SOURCES.gme],
    related: [
      { href: "/ressources/dc1-dc2-acte-d-engagement", label: "DC1, DC2, acte d'engagement expliqués" },
      { href: "/ressources/mots-des-marches-publics", label: "Les mots des marchés publics" },
      { href: "/opportunites", label: "Préparer une candidature sur une offre ouverte" },
    ],
  },
  {
    slug: "marche-public-ou-client-prive",
    publishOn: "2027-01-07",
    title: "Marché public ou client privé : qui paie le mieux et le plus vite ?",
    description: "Délais de paiement, avance, retards, papiers : ce qui change vraiment pour votre trésorerie entre une mairie et un client privé.",
    audience: "Fournisseurs",
    updated: UPDATED,
    note: NOTE,
    table: {
      caption: "Marché public et client privé comparés",
      head: [FIRST, "Marché public", "Client privé (entreprise)"],
      rows: [
        ["Délai de paiement", "30 jours au plus pour l'État, les mairies, les départements et les régions, 50 jours pour les hôpitaux publics", "30 jours si rien n'est écrit, jusqu'à 60 jours si le contrat le prévoit"],
        ["Peut-on changer ce délai", "Non, la loi le fixe", "Oui, dans certaines limites"],
        ["Avance avant de commencer", "Obligatoire au-dessus de 50 000 € HT et de 2 mois de travail", "Seulement si vous la négociez"],
        ["En cas de retard", "Intérêts automatiques et 40 € de frais", "Pénalités de retard et frais de recouvrement, à réclamer vous-même"],
        ["Comment envoyer la facture", "Sur Chorus Pro", "Selon votre client et les règles de la facture électronique"],
        ["Avant de signer", "Un dossier et une date limite à respecter", "Un devis, puis une négociation"],
      ],
    },
    sections: [
      {
        heading: "Les points forts du marché public",
        bullets: ["Le délai de paiement est connu d'avance et l'acheteur ne peut pas l'allonger.", "Le travail dure parfois plusieurs années, ce qui aide à prévoir.", "Une référence publique rassure vos futurs clients."],
      },
      {
        heading: "Les points forts du client privé",
        bullets: ["Vous pouvez démarrer en quelques jours, sans dossier.", "Vous négociez le prix, l'acompte et les dates.", "Un client content peut vous rappeler directement."],
      },
      {
        heading: "Ce qui retarde le paiement d'un marché public",
        bullets: ["Une facture déposée sans le bon numéro d'engagement ou de service.", "Un travail que l'acheteur n'a pas encore vérifié : il paie une fois le service constaté.", "Une facture envoyée par e-mail au lieu de Chorus Pro."],
      },
      {
        heading: "Notre avis : gardez les deux",
        paragraphs: ["Le privé fait rentrer de l'argent vite, le public apporte de la régularité. Si vous démarrez, visez un premier petit marché public par an, sans lâcher vos clients habituels."],
      },
    ],
    faq: [
      { question: "Que faire si une mairie paie en retard ?", answer: "Vérifiez d'abord la date de mise à disposition de la facture dans Chorus Pro. Passé le délai, les intérêts de retard sont dus automatiquement, avec une indemnité de 40 €." },
      { question: "Quel est le montant de l'avance pour une PME ?", answer: "Au moins 30 % pour un marché de l'État. Pour les grandes collectivités et certains établissements publics de l'État, le minimum est de 10 %. Le contrat indique le taux exact." },
      { question: "Un particulier est-il concerné par ces délais ?", answer: "Non. Cette page compare l'acheteur public et le client professionnel. Avec un particulier, c'est votre devis qui fixe le paiement." },
    ],
    sources: [SOURCES.paiement, SOURCES.b2b],
    related: [
      { href: "/ressources/appels-d-offres-micro-entreprise", label: "Répondre en micro-entreprise" },
      { href: "/ressources/repondre-appel-d-offres-artisan", label: "Répondre à un appel d'offres quand on est artisan" },
      { href: "/opportunites", label: "Les offres ouvertes en ce moment" },
    ],
  },
  {
    slug: "mapa-ou-appel-d-offres",
    publishOn: "2027-01-12",
    title: "MAPA ou appel d'offres : quelle différence pour vous ?",
    description: "Le MAPA est plus souple, l'appel d'offres suit des règles strictes. Montants, délais, négociation : ce qui change quand vous répondez.",
    audience: "Fournisseurs",
    updated: UPDATED,
    note: NOTE,
    table: {
      caption: "MAPA et appel d'offres comparés",
      head: [FIRST, "MAPA (procédure adaptée)", "Appel d'offres"],
      rows: [
        ["Montant, pour une mairie ou une région", "Moins de 216 000 € HT, ou 5 404 000 € HT pour des travaux", "À partir de ces montants"],
        ["Montant, pour l'État", "Moins de 140 000 € HT, ou 5 404 000 € HT pour des travaux", "À partir de ces montants"],
        ["Qui fixe les règles", "L'acheteur, dans son règlement", "La loi, de façon précise"],
        ["Négociation du prix", "Possible si l'acheteur l'a prévue", "Interdite"],
        ["Temps pour répondre", "Fixé par l'acheteur, parfois court", "En général 30 jours au moins"],
        ["Pour une petite entreprise", "Le meilleur point de départ", "Surtout par lots, ou à plusieurs"],
      ],
    },
    sections: [
      {
        heading: "En dessous du MAPA : les marchés sans annonce",
        paragraphs: [
          "Pour les petits montants, l'acheteur peut choisir une entreprise sans publier d'annonce. La limite est de 60 000 € HT pour les fournitures et les services. Pour les travaux, elle était de 100 000 € HT en 2026 et passe à 140 000 € HT pour les marchés lancés à partir du 1er janvier 2027.",
          "Ces marchés ne se voient sur aucun site. Pour en profiter, il faut être connu : présentez votre entreprise aux mairies et aux établissements publics proches de chez vous.",
        ],
      },
      {
        heading: "Répondre à un MAPA",
        bullets: ["Regardez la date limite tout de suite : le délai peut être court.", "Donnez votre meilleur prix dès le départ, car l'acheteur peut choisir sans négocier s'il l'a annoncé.", "Restez simple : un dossier clair et complet suffit souvent."],
      },
      {
        heading: "Répondre à un appel d'offres",
        bullets: ["Votre offre ne pourra plus changer après le dépôt : relisez chaque prix.", "Répondez à chaque critère, dans l'ordre du règlement.", "Cherchez les lots : une seule partie du marché peut être à votre taille."],
      },
    ],
    faq: [
      { question: "Que veut dire MAPA ?", answer: "Marché à procédure adaptée. L'acheteur organise la consultation comme il le souhaite, en restant juste avec tous les candidats." },
      { question: "Comment savoir si une annonce est un MAPA ?", answer: "La procédure est écrite dans l'annonce et dans le règlement de la consultation : « procédure adaptée » ou « appel d'offres ouvert »." },
      { question: "Faut-il déposer sa réponse en ligne ?", answer: "Oui, au-dessus de 60 000 € : une réponse papier n'est pas acceptée. En dessous, suivez ce que demande l'acheteur." },
    ],
    sources: [SOURCES.seuils, SOURCES.concourir, SOURCES.loi2026, SOURCES.appel, SOURCES.mapaNego, SOURCES.delai],
    related: [
      { href: "/ressources/appels-d-offres-micro-entreprise", label: "Répondre en micro-entreprise" },
      { href: "/ressources/mots-des-marches-publics", label: "Les mots des marchés publics" },
      { href: "/opportunites", label: "Les offres ouvertes en ce moment" },
    ],
  },
  {
    slug: "place-maximilien-megalis-aws",
    publishOn: "2027-01-14",
    title: "PLACE, Maximilien, Mégalis, AWS : sur quelle plateforme s'inscrire ?",
    description: "Quatre plateformes où les acheteurs publics déposent leurs marchés. Qui les utilise, dans quelle région, et par laquelle commencer.",
    audience: "Fournisseurs",
    updated: UPDATED,
    note: NOTE,
    table: {
      caption: "Quatre plateformes de marchés publics comparées",
      head: ["Plateforme", "Quels acheteurs", "Zone", "Alertes"],
      rows: [
        ["PLACE", "L'État, ses établissements et la sécurité sociale", "Toute la France", "Chaque jour ou chaque semaine"],
        ["Maximilien", "Des acheteurs publics franciliens", "Île-de-France", "Chaque jour ou chaque semaine"],
        ["Mégalis", "Les collectivités bretonnes", "Bretagne", "Chaque jour ou chaque semaine"],
        ["AWS (marches-publics.info)", "Des collectivités et administrations de toutes les régions", "Toute la France", "Alerte gratuite"],
      ],
    },
    sections: [
      {
        heading: "Pourquoi il y en a autant",
        paragraphs: ["Chaque acheteur public choisit sa plateforme, qu'on appelle son profil d'acheteur. Il y publie ses marchés et y reçoit les réponses. C'est donc l'acheteur qui décide où vous devez déposer, pas vous."],
      },
      {
        heading: "Par laquelle commencer",
        bullets: ["Vous êtes en Île-de-France : Maximilien, puis PLACE.", "Vous êtes en Bretagne : Mégalis, puis PLACE.", "Vous êtes ailleurs : AWS, puis la plateforme utilisée par votre région ou votre département.", "Vous visez les ministères, les préfectures ou les universités : PLACE."],
      },
      {
        heading: "Préparez votre compte avant d'en avoir besoin",
        bullets: ["Créez le compte avec une adresse e-mail que vous lisez tous les jours : les questions de l'acheteur y arrivent.", "Faites un dépôt d'essai quand la plateforme le permet, comme sur PLACE.", "Donnez des noms simples à vos fichiers, sans accent ni signe spécial.", "Déposez la veille, jamais dans la dernière heure."],
      },
      {
        heading: "Et LinkProB2B dans tout ça ?",
        paragraphs: ["LinkProB2B ne remplace pas ces plateformes. Nous rassemblons les annonces du BOAMP et de TED, nous vous aidons à préparer le dossier, puis nous vous envoyons sur la plateforme de l'acheteur pour le dépôt."],
      },
    ],
    faq: [
      { question: "L'inscription est-elle gratuite pour une entreprise ?", answer: "L'accès aux annonces et au dossier du marché est gratuit sur le site d'un acheteur public. C'est la règle pour toutes ces plateformes." },
      { question: "Faut-il un compte sur chaque plateforme ?", answer: "Seulement sur celles où vous répondez. Le compte sert aussi à être prévenu si l'acheteur modifie son dossier." },
      { question: "Comment savoir où déposer ma réponse ?", answer: "L'adresse est écrite dans l'annonce et dans le règlement de la consultation. Vérifiez-la avant de préparer vos fichiers." },
    ],
    sources: [SOURCES.place, SOURCES.maximilien, SOURCES.megalis, SOURCES.aws, SOURCES.concourir],
    related: [
      { href: "/ressources/boamp-ou-ted", label: "BOAMP ou TED" },
      { href: "/ressources/ou-trouver-des-appels-d-offres", label: "Où trouver des appels d'offres" },
      { href: "/acheteurs", label: "Les acheteurs publics et leurs marchés" },
    ],
  },
  {
    slug: "memoire-technique-seul-ou-aide",
    publishOn: "2027-01-19",
    title: "Mémoire technique : l'écrire seul ou se faire aider ?",
    description: "Le mémoire technique explique comment vous ferez le travail. Faut-il l'écrire seul, avec un outil ou avec un professionnel ? Comment décider selon le marché.",
    audience: "Fournisseurs",
    updated: UPDATED,
    note: NOTE,
    table: {
      caption: "Trois façons d'écrire un mémoire technique",
      head: [FIRST, "Seul", "Avec un outil guidé", "Avec un professionnel"],
      rows: [
        ["Ce que ça coûte", "Votre temps", "Votre temps, parfois un abonnement", "Un prix sur devis ou au forfait"],
        ["Ce que vous faites", "Tout, de la page blanche à la relecture", "Vous répondez à des questions, puis vous corrigez", "Vous expliquez votre métier, puis vous validez"],
        ["Le point fort", "Personne ne connaît mieux votre travail", "Vous n'oubliez pas de partie importante", "Un regard extérieur et de l'expérience"],
        ["Le risque", "Oublier un critère de l'acheteur", "Garder un texte trop général", "Un texte qui ne vous ressemble pas"],
        ["Pour quel marché", "Un petit marché, dans votre métier habituel", "Des réponses régulières", "Un gros marché, ou très important pour vous"],
      ],
    },
    sections: [
      {
        heading: "Faut-il toujours un mémoire technique ?",
        paragraphs: ["Non. Pour un marché de moins de 60 000 € HT, un simple devis suffit le plus souvent. Regardez le règlement de la consultation : s'il demande un mémoire technique et que vous l'oubliez, votre offre est écartée."],
      },
      {
        heading: "Ce que l'acheteur veut y trouver",
        bullets: ["Votre entreprise : votre activité, votre savoir-faire, vos équipes et votre matériel.", "Votre méthode : comment vous allez faire le travail, le contrôler et le livrer.", "Vos réponses : un point pour chaque demande du cahier des charges.", "L'environnement : déchets, matériaux, trajets. Les acheteurs doivent en tenir compte depuis le 21 août 2026."],
      },
      {
        heading: "Faites-vous aider si",
        bullets: ["La note technique compte pour beaucoup dans le choix de l'acheteur.", "Vous avez déjà perdu plusieurs marchés sur la partie technique.", "Le marché peut représenter une grande part de votre chiffre d'affaires."],
      },
      {
        heading: "Les erreurs qui coûtent des points",
        bullets: ["Copier le mémoire d'un autre marché sans l'adapter.", "Écrire « nous sommes sérieux » au lieu de donner des noms, des dates et des moyens.", "Dépasser le nombre de pages demandé.", "Oublier de répondre à un critère du règlement."],
      },
    ],
    faq: [
      { question: "Existe-t-il un modèle officiel de mémoire technique ?", answer: "Non. Vous êtes libre de le présenter comme vous voulez, sauf si l'acheteur fixe des règles, par exemple un nombre de pages." },
      { question: "Peut-on réutiliser le même mémoire ?", answer: "Vous pouvez garder la présentation de votre entreprise. La méthode, elle, doit être réécrite pour chaque marché." },
      { question: "Que propose LinkProB2B ?", answer: "Une préparation guidée du mémoire dans votre candidature, et la possibilité de contacter une professionnelle des marchés publics si vous préférez lui confier ce travail." },
    ],
    sources: [SOURCES.offre],
    related: [
      { href: "/ressources/repondre-appel-d-offres-artisan", label: "Répondre à un appel d'offres quand on est artisan" },
      { href: "/ressources/mots-des-marches-publics", label: "Les mots des marchés publics" },
      { href: "/opportunites", label: "Préparer une candidature sur une offre ouverte" },
    ],
  },
  {
    slug: "accord-cadre-ou-marche-simple",
    publishOn: "2027-01-21",
    title: "Accord-cadre ou marché simple : à quoi vous engagez-vous ?",
    description: "Dans un marché simple, vous savez ce que vous allez faire. Dans un accord-cadre, les commandes arrivent plus tard. Ce qu'il faut regarder avant de répondre.",
    audience: "Fournisseurs",
    updated: UPDATED,
    note: NOTE,
    table: {
      caption: "Accord-cadre et marché simple comparés",
      head: [FIRST, "Marché simple", "Accord-cadre"],
      rows: [
        ["Ce que vous signez", "Un travail précis, à un prix connu", "Des règles et des prix pour des commandes à venir"],
        ["Quantité de travail", "Connue dès le départ", "Incertaine : regardez le minimum et le maximum"],
        ["Durée", "Le temps du travail prévu", "4 ans au plus en général"],
        ["Nombre de gagnants", "Un par lot", "Un ou plusieurs"],
        ["Comment arrive le travail", "Vous commencez après la signature", "Par bons de commande, ou par une nouvelle mise en concurrence entre les gagnants"],
        ["Pour quel besoin", "Un chantier, un achat précis", "Entretien, dépannage, fournitures régulières"],
      ],
    },
    sections: [
      {
        heading: "Le chiffre à chercher en premier : le minimum",
        paragraphs: [
          "Un accord-cadre indique un montant maximum. Ce n'est pas ce que vous allez gagner, c'est le plafond. Le seul montant sur lequel vous pouvez compter est le minimum, quand il y en a un : si l'acheteur commande moins, vous pouvez demander une indemnité.",
          "S'il n'y a pas de minimum, l'acheteur peut très bien commander peu. Ne recrutez pas et n'achetez pas de matériel seulement sur la base du maximum.",
        ],
      },
      {
        heading: "Un accord-cadre est fait pour vous si",
        bullets: ["Vous pouvez intervenir vite, plusieurs fois par an.", "Vos prix tiennent sur plusieurs années, ou le contrat prévoit de les réviser.", "Vous cherchez un client régulier plus qu'un gros chantier."],
      },
      {
        heading: "Préférez un marché simple si",
        bullets: ["Votre planning est déjà chargé et vous voulez des dates fixes.", "Vous avez besoin de connaître le montant exact avant de vous engager.", "C'est votre première réponse et vous voulez un cadre facile à comprendre."],
      },
      {
        heading: "Quatre questions avant de déposer",
        bullets: ["Y a-t-il un montant minimum ?", "Combien d'entreprises seront retenues ?", "En combien de temps faut-il intervenir après une commande ?", "Les prix peuvent-ils augmenter pendant le contrat ?"],
      },
    ],
    faq: [
      { question: "Un accord-cadre garantit-il du travail ?", answer: "Seulement à hauteur du minimum écrit dans le contrat. Sans minimum, l'acheteur n'est pas obligé de commander." },
      { question: "Qu'est-ce qu'un marché subséquent ?", answer: "C'est un contrat passé pendant l'accord-cadre, quand tout n'était pas fixé au départ. S'il y a plusieurs gagnants, ils sont remis en concurrence." },
      { question: "Combien de temps dure un accord-cadre ?", answer: "Quatre ans au plus pour la plupart des acheteurs publics, sauf cas exceptionnel. La limite est de huit ans pour certains acheteurs des secteurs de l'eau, de l'énergie ou des transports." },
    ],
    sources: [SOURCES.cadreDuree, SOURCES.cadreBons, SOURCES.cadre],
    related: [
      { href: "/ressources/mots-des-marches-publics", label: "Les mots des marchés publics" },
      { href: "/ressources/repondre-appel-d-offres-artisan", label: "Répondre à un appel d'offres quand on est artisan" },
      { href: "/opportunites", label: "Les offres ouvertes en ce moment" },
    ],
  },
];
