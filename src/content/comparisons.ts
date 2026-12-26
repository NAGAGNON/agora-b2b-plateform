import type { Guide } from "@/content/guides";

/**
 * Comparaisons avec d'autres services d'appels d'offres. Règles : uniquement des faits publiés par les éditeurs eux-mêmes
 * (liens en bas de page), datés, avec les limites de LinkProB2B et les cas où l'autre service convient mieux.
 * À relire quand un prix ou une formule change, ici ou chez eux.
 */
const UPDATED = "24 décembre 2026";
const NOTE =
  "Nous éditons LinkProB2B : cette page n'est donc pas neutre, mais elle s'appuie seulement sur ce que chaque service publie sur son site. Les prix et les formules peuvent changer. Si vous voyez une erreur, dites-le-nous et nous la corrigeons.";

const SOURCES = {
  boamp: { label: "BOAMP : service d'alerte", url: "https://www.boamp.fr/pages/entreprise-service-dalerte/" },
  place: { label: "PLACE : marchés publics de l'État", url: "https://www.marches-publics.gouv.fr/entreprise" },
  fm: { label: "France Marchés : foire aux questions", url: "https://www.francemarches.com/faq" },
  fmAbout: { label: "France Marchés : à propos", url: "https://www.francemarches.com/apropos" },
  mo: { label: "Marchés Online : formules pour les entreprises", url: "https://www.marchesonline.com/abonnement-entreprise" },
  dt: { label: "Doubletrade : présentation", url: "https://www.doubletrade.com/" },
  dtTrial: { label: "Doubletrade : demande de démonstration", url: "https://www.doubletrade.com/demande-de-demo/" },
  explain: { label: "Explain : tarifs", url: "https://explain.fr/tarifs" },
};

const LINKPRO_PRICE = "Inscription gratuite, formule Pro à 29 € HT par mois";

export const COMPARISONS: Guide[] = [
  {
    slug: "comparatif-sites-appels-d-offres",
    title: "Meilleurs sites d'appels d'offres pour artisans et TPE : le comparatif",
    seoTitle: "Meilleurs sites d'appels d'offres (artisans, TPE) : comparatif",
    description: "BOAMP, France Marchés, Marchés Online, Doubletrade, Explain, LinkProB2B : prix, alertes et aide pour répondre, comparés simplement pour les petites entreprises.",
    audience: "Fournisseurs",
    updated: UPDATED,
    note: NOTE,
    table: {
      caption: "Sept services d'appels d'offres comparés",
      head: ["Service", "Pour qui", "Prix affiché", "Alertes", "Aide pour répondre"],
      rows: [
        ["BOAMP", "Toutes les entreprises", "Gratuit, site officiel", "Jusqu'à 10 alertes, chaque jour", "Non, il publie les annonces"],
        ["PLACE", "Celles qui visent les marchés de l'État", "Gratuit, site officiel", "Oui", "Dépôt de la réponse en ligne, guides d'utilisation"],
        ["France Marchés", "TPE et PME", "Gratuit", "Sans limite, chaque matin", "Articles pratiques, pas de réponse depuis le site"],
        ["Marchés Online", "Toutes les entreprises", "Accès libre gratuit, veille intégrale à partir de 25 € par mois", "5 alertes en accès libre, sans limite en veille intégrale", "Actualités, tutoriels et formulaires"],
        ["Doubletrade", "PME et grands groupes", "Pas de prix affiché, démonstration ou essai sur demande", "Oui, marchés publics et privés", "Aide au choix des marchés et à la candidature"],
        ["Explain", "PME et grands groupes", "Veille sur devis, aide à la réponse à partir de 299 € par mois", "Oui, dans l'offre de veille", "Analyse du marché et rédaction du mémoire technique"],
        ["LinkProB2B", "Artisans, TPE et PME", LINKPRO_PRICE, "Chaque matin de la semaine, par métier et département", "Offres expliquées simplement, candidature guidée pièce par pièce"],
      ],
    },
    sections: [
      {
        heading: "Lequel choisir selon votre situation",
        bullets: [
          "Vous voulez seulement lire les annonces officielles : le BOAMP suffit, il est gratuit.",
          "Vous voulez le plus d'annonces possible sans payer : France Marchés reprend la presse régionale, le BOAMP, le journal officiel européen et des sites d'acheteurs.",
          "Vous débutez et vous ne savez pas quoi préparer : LinkProB2B explique chaque offre et vous guide jusqu'au dépôt.",
          "Vous avez une équipe commerciale et vous suivez aussi les marchés privés : Doubletrade est conçu pour cela.",
          "Vous répondez à des dizaines de marchés par an et la rédaction vous prend trop de temps : regardez Explain.",
        ],
      },
      {
        heading: "Ce qui compte vraiment pour une petite entreprise",
        bullets: [
          "Le tri : dix offres de votre métier et de votre département valent mieux que mille annonces à parcourir.",
          "La clarté : ce que l'acheteur attend, la date limite et les documents à fournir doivent se voir en une minute.",
          "L'aide au dossier : beaucoup de petites entreprises abandonnent devant le DC1, le DC2 ou l'acte d'engagement.",
          "Le prix : commencez par les services gratuits, et payez seulement si vous gagnez du temps ou des marchés.",
        ],
      },
      {
        heading: "Les limites de LinkProB2B",
        bullets: [
          "Nos annonces viennent surtout du BOAMP et du journal officiel européen (TED). Une petite annonce parue seulement dans un journal local peut nous échapper.",
          "Nous ne suivons ni les chantiers privés ni les marchés à l'étranger.",
          "Le service est récent : nous l'améliorons chaque semaine avec les retours des entreprises.",
        ],
      },
      {
        heading: "Notre conseil : en utiliser deux",
        paragraphs: [
          "Rien n'oblige à choisir un seul site. Une alerte gratuite au BOAMP ou sur France Marchés, et LinkProB2B pour comprendre les offres et préparer vos réponses : c'est une bonne base pour démarrer sans dépenser.",
        ],
      },
    ],
    faq: [
      { question: "Quel est le meilleur site d'appels d'offres gratuit ?", answer: "Pour lire les annonces officielles, le BOAMP. Pour la liste la plus large, France Marchés. Pour comprendre une offre et préparer sa candidature quand on débute, LinkProB2B, dont l'inscription est gratuite." },
      { question: "Faut-il payer pour trouver des marchés publics ?", answer: "Non. Les annonces de marchés publics sont accessibles gratuitement. Les abonnements servent à gagner du temps : tri, explications, aide à la réponse, suivi des résultats." },
      { question: "Peut-on répondre directement depuis ces sites ?", answer: "La réponse se dépose sur la plateforme choisie par l'acheteur, indiquée dans l'annonce. LinkProB2B prépare le dossier avec vous puis vous envoie au bon endroit pour le dépôt." },
    ],
    sources: [SOURCES.boamp, SOURCES.place, SOURCES.fm, SOURCES.fmAbout, SOURCES.mo, SOURCES.dt, SOURCES.dtTrial, SOURCES.explain],
    related: [
      { href: "/ressources/alternative-france-marches", label: "Alternative à France Marchés" },
      { href: "/ressources/alternative-doubletrade", label: "Alternative à Doubletrade" },
      { href: "/ressources/ou-trouver-des-appels-d-offres", label: "Où trouver des appels d'offres : les sources officielles" },
    ],
  },
  {
    slug: "alternative-france-marches",
    title: "Alternative à France Marchés pour les artisans et les TPE",
    description: "France Marchés est gratuit et très complet. Voici ce qu'il fait bien, ce qu'il ne fait pas, et quand LinkProB2B est plus utile pour une petite entreprise.",
    audience: "Fournisseurs",
    updated: UPDATED,
    note: NOTE,
    table: {
      caption: "France Marchés et LinkProB2B côte à côte",
      head: ["Ce que vous cherchez", "France Marchés", "LinkProB2B"],
      rows: [
        ["Prix", "Gratuit", LINKPRO_PRICE],
        ["Sources", "Plus de 300 journaux régionaux, BOAMP, journal officiel européen, sites d'acheteurs", "BOAMP et journal officiel européen (TED)"],
        ["Alertes", "Sans limite de nombre, chaque matin", "Chaque matin de la semaine, par métier et département"],
        ["Comprendre l'offre", "Le texte de l'annonce", "Un résumé simple : besoin, date limite, documents à fournir"],
        ["Préparer le dossier", "Articles pratiques", "Candidature guidée : DC1, DC2, attestations, mémoire technique"],
        ["Sous-traitance", "Non annoncé par le site", "Entreprises qui viennent de gagner, classées par département"],
        ["Se faire connaître", "Non annoncé par le site", "Fiche dans l'annuaire, messagerie, campagnes de visibilité"],
      ],
    },
    sections: [
      {
        heading: "Ce que France Marchés fait très bien",
        paragraphs: [
          "France Marchés est édité par la presse quotidienne régionale. Le service est gratuit, le nombre d'alertes n'est pas limité, et il reprend des annonces de plus de 300 journaux en plus du BOAMP et du journal officiel européen. Si vous voulez la liste la plus large possible, gardez-le.",
        ],
      },
      {
        heading: "Quand LinkProB2B est plus utile",
        bullets: [
          "Vous recevez trop d'annonces et vous voulez voir tout de suite si l'offre est faite pour vous.",
          "Vous n'avez jamais répondu à un marché public et vous cherchez un guide pas à pas.",
          "Le marché est trop gros pour vous : vous préférez contacter l'entreprise qui l'a gagné et proposer votre sous-traitance.",
          "Vous voulez aussi être trouvé par d'autres entreprises, pas seulement chercher.",
        ],
      },
      {
        heading: "Quand rester sur France Marchés",
        bullets: [
          "Vous savez déjà monter un dossier et vous voulez seulement les annonces.",
          "Vous visez de petits marchés locaux publiés dans la presse régionale : nous n'avons pas toutes ces annonces.",
        ],
      },
      {
        heading: "Les deux ensemble",
        paragraphs: ["Beaucoup d'entreprises ont intérêt à garder leurs alertes gratuites sur France Marchés et à utiliser LinkProB2B pour préparer leurs réponses et trouver des partenaires."],
      },
    ],
    faq: [
      { question: "France Marchés est-il vraiment gratuit ?", answer: "Oui. Sa foire aux questions indique que le service est entièrement gratuit. Il faut seulement créer un compte pour recevoir les alertes." },
      { question: "Peut-on répondre à un marché depuis France Marchés ?", answer: "Non. Le site précise qu'il faut passer par le profil d'acheteur de l'organisme qui publie le marché. C'est la règle pour presque tous les sites d'annonces : sur LinkProB2B, vous préparez le dossier, puis vous le déposez sur la plateforme de l'acheteur." },
      { question: "LinkProB2B remplace-t-il France Marchés ?", answer: "Pas pour la quantité d'annonces : France Marchés a plus de sources. LinkProB2B est surtout utile pour comprendre les offres, préparer sa candidature et trouver de la sous-traitance." },
    ],
    sources: [SOURCES.fm, SOURCES.fmAbout],
    related: [
      { href: "/ressources/comparatif-sites-appels-d-offres", label: "Comparatif des sites d'appels d'offres" },
      { href: "/ressources/appels-d-offres-micro-entreprise", label: "Répondre à un appel d'offres en micro-entreprise" },
      { href: "/sous-traitance", label: "Les entreprises qui viennent de gagner des marchés" },
    ],
  },
  {
    slug: "alternative-doubletrade",
    title: "Alternative à Doubletrade pour les petites entreprises",
    description: "Doubletrade couvre les marchés publics et privés, en France et à l'étranger. Pour un artisan ou une TPE, voici comment savoir s'il vous faut un outil plus simple.",
    audience: "Fournisseurs",
    updated: UPDATED,
    note: NOTE,
    table: {
      caption: "Doubletrade et LinkProB2B côte à côte",
      head: ["Ce que vous cherchez", "Doubletrade", "LinkProB2B"],
      rows: [
        ["Pour qui", "PME et grands groupes", "Artisans, TPE et PME"],
        ["Prix", "Pas de prix affiché, démonstration ou essai sur demande", LINKPRO_PRICE],
        ["Pour commencer", "Demander une démonstration ou un essai", "Créer un compte gratuit en ligne"],
        ["Marchés publics", "Toutes les publications officielles, la presse et les sites d'acheteurs", "BOAMP et journal officiel européen (TED)"],
        ["Marchés privés et étranger", "Oui, dans plus de 200 pays", "Besoins publiés par des entreprises inscrites, en France"],
        ["Préparer le dossier", "Modules d'aide à la candidature", "Candidature guidée, une question à la fois"],
        ["Sous-traitance", "Recherche de partenaires", "Entreprises qui viennent de gagner, classées par département"],
      ],
    },
    sections: [
      {
        heading: "Ce que Doubletrade fait très bien",
        paragraphs: [
          "Doubletrade existe depuis 30 ans et annonce plus de 10 000 clients. Le service suit les marchés publics et privés, repère les projets en amont et couvre l'étranger. Pour une entreprise qui a une équipe commerciale et répond souvent, c'est un outil complet.",
        ],
      },
      {
        heading: "Quand un outil plus simple suffit",
        bullets: [
          "Vous êtes seul ou peu nombreux, et vous répondez à quelques marchés par an.",
          "Vous travaillez dans un ou deux départements et vous n'avez pas besoin de l'étranger.",
          "Vous voulez commencer tout de suite, sans rendez-vous commercial.",
          "Vous avez surtout besoin qu'on vous explique l'offre et les documents.",
        ],
      },
      {
        heading: "Quand choisir Doubletrade",
        bullets: [
          "Vous suivez aussi les projets privés, par exemple dans la construction.",
          "Vous voulez repérer les projets avant la publication de l'appel d'offres.",
          "Plusieurs personnes travaillent sur vos réponses et vous avez un budget pour cela.",
        ],
      },
      {
        heading: "Comment décider sans se tromper",
        paragraphs: [
          "Demandez une démonstration et un devis à Doubletrade, puis testez LinkProB2B gratuitement avec votre métier et votre département. Comparez le nombre d'offres vraiment utiles reçues en une semaine, pas le nombre total d'annonces.",
        ],
      },
    ],
    faq: [
      { question: "Combien coûte Doubletrade ?", answer: "Doubletrade n'affichait pas de prix sur son site en décembre 2026. Il faut demander une démonstration pour obtenir un tarif." },
      { question: "LinkProB2B propose-t-il des marchés privés ?", answer: "Oui, mais seulement les besoins publiés par des entreprises inscrites sur la plateforme. Nous ne suivons pas les chantiers privés comme le fait Doubletrade." },
      { question: "Existe-t-il d'autres solutions gratuites ?", answer: "Oui. Le BOAMP et France Marchés sont gratuits. Notre comparatif des sites d'appels d'offres détaille leurs différences." },
    ],
    sources: [SOURCES.dt, SOURCES.dtTrial],
    related: [
      { href: "/ressources/comparatif-sites-appels-d-offres", label: "Comparatif des sites d'appels d'offres" },
      { href: "/ressources/dc1-dc2-acte-d-engagement", label: "DC1, DC2, acte d'engagement expliqués" },
      { href: "/tarifs", label: "Les tarifs de LinkProB2B" },
    ],
  },
];
