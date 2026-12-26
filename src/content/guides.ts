import { COMPARISONS } from "@/content/comparisons";
import { WEEKLY_COMPARISONS } from "@/content/weekly-comparisons";

/**
 * Guides pratiques rédigés pour LinkProB2B. Conseils généraux — aucun chiffre,
 * témoignage ou cas client n'est inventé.
 */
export type Guide = {
  slug: string;
  title: string;
  /** Titre pour Google (65 signes au plus) quand celui de la page est plus long */
  seoTitle?: string;
  description: string;
  audience: "Demandeurs" | "Fournisseurs" | "Tous";
  sections: { heading: string; paragraphs?: string[]; bullets?: string[] }[];
  faq?: { question: string; answer: string }[];
  /** Pages de comparaison : date de vérification, avertissement, tableau, sources et liens conseillés */
  updated?: string;
  note?: string;
  table?: { caption: string; head: string[]; rows: string[][] };
  sources?: { label: string; url: string }[];
  related?: { href: string; label: string }[];
  /** Jour de parution (Paris, AAAA-MM-JJ) : avant cette date, la page n'existe nulle part sur le site */
  publishOn?: string;
};

const BASE_GUIDES: Guide[] = [
  {
    slug: "ou-trouver-des-appels-d-offres",
    title: "Où trouver des appels d'offres en 2026 : les meilleurs sites",
    description: "BOAMP, journal européen TED, sites des acheteurs, journaux d'annonces légales : où sont publiés les marchés publics, et comment tous les recevoir au même endroit.",
    audience: "Fournisseurs",
    sections: [
      {
        heading: "Les annonces sont publiées à plusieurs endroits",
        paragraphs: [
          "En France, un acheteur public (mairie, département, hôpital, office HLM, établissement public…) doit faire connaître ses besoins. Selon le montant et le type de marché, l'annonce paraît sur un ou plusieurs supports. Une entreprise qui ne regarde qu'un seul site passe donc à côté d'une partie des offres.",
        ],
      },
      {
        heading: "1. Le BOAMP, le journal officiel des marchés publics",
        bullets: [
          "Le Bulletin officiel des annonces des marchés publics (boamp.fr) publie les annonces des marchés importants des acheteurs français.",
          "Gratuit et officiel : chaque annonce donne l'acheteur, la date limite et le lien vers le dossier.",
          "Ses données sont ouvertes : n'importe quel site peut les reprendre en citant la source.",
        ],
      },
      {
        heading: "2. TED, le journal officiel de l'Union européenne",
        bullets: [
          "Les marchés au-dessus des seuils européens sont aussi publiés sur TED (ted.europa.eu), dans toutes les langues de l'Union.",
          "On y trouve les grands marchés français, souvent sur plusieurs années.",
        ],
      },
      {
        heading: "3. Les sites des acheteurs (profils d'acheteur)",
        bullets: [
          "Chaque acheteur publie son dossier complet et reçoit les offres sur son « profil d'acheteur » : le site où l'on télécharge le règlement et le cahier des charges, puis où l'on dépose sa réponse.",
          "Exemples connus : PLACE (achats de l'État), Maximilien (Île-de-France), Mégalis (Bretagne), AWS-Achat, Marchés Sécurisés, achatpublic.com.",
          "Les petits marchés y sont souvent publiés seuls, sans annonce au BOAMP.",
        ],
      },
      {
        heading: "4. Les journaux d'annonces légales et la presse locale",
        paragraphs: ["Pour une partie des marchés, l'acheteur peut choisir un journal habilité à publier les annonces légales dans son département, au lieu du BOAMP."],
      },
      {
        heading: "Tout recevoir au même endroit avec LinkProB2B",
        bullets: [
          "LinkProB2B reprend chaque jour toutes les annonces ouvertes du BOAMP et des marchés français publiés sur TED, et les classe par métier, département et région.",
          "Une fiche en français simple explique chaque offre : ce que veut l'acheteur, les pièces à fournir, comment l'offre est notée et où déposer.",
          "Une alerte gratuite vous envoie chaque matin, du lundi au vendredi, les nouvelles offres de votre métier et de votre zone.",
          "Le dépôt de la réponse se fait toujours sur le site de l'acheteur : LinkProB2B vous y mène directement.",
        ],
      },
    ],
    faq: [
      { question: "Quel est le meilleur site pour trouver des appels d'offres gratuits ?", answer: "Le BOAMP est la source officielle française et il est gratuit. Pour ne rien manquer sans consulter plusieurs sites chaque jour, LinkProB2B regroupe gratuitement les annonces du BOAMP et de TED, triées par métier et par zone, avec une alerte chaque matin." },
      { question: "Faut-il payer pour répondre à un appel d'offres public ?", answer: "Non. Le dossier de consultation se télécharge gratuitement sur le site de l'acheteur, et le dépôt de la réponse est gratuit." },
      { question: "Comment trouver les appels d'offres de mon département ?", answer: "Sur LinkProB2B, chaque région et chaque département a sa page d'appels d'offres ouverts, mise à jour chaque jour. Vous pouvez aussi choisir votre métier pour ne voir que les offres qui vous concernent." },
    ],
  },
  {
    slug: "rediger-un-cahier-des-charges",
    title: "Rédiger un cahier des charges clair",
    description: "Les rubriques indispensables pour obtenir des réponses comparables de vos fournisseurs.",
    audience: "Demandeurs",
    sections: [
      { heading: "Pourquoi c'est important", paragraphs: ["Un besoin bien décrit permet aux fournisseurs de répondre vite et précisément, et à vous de comparer des offres homogènes. Les imprécisions se paient en échanges supplémentaires, en devis difficiles à comparer et en avenants."] },
      { heading: "Les rubriques à prévoir", bullets: ["Contexte : votre activité, le site concerné, ce qui motive le besoin.", "Périmètre : ce qui est inclus et ce qui ne l'est pas.", "Exigences techniques : équipements, normes, habilitations requises.", "Contraintes : horaires d'intervention, accès au site, règles de sécurité, continuité de production.", "Calendrier : date de démarrage souhaitée, jalons, date limite de réponse.", "Critères de sélection et leur pondération (prix, délai, références, méthodologie…).", "Format de réponse attendu : décomposition du prix, planning, pièces à fournir."] },
      { heading: "Conseils pratiques", bullets: ["Joignez plans, photos et références d'équipements : ils évitent de nombreuses questions.", "Indiquez un budget ou une fourchette si possible : vous recevrez des propositions réalistes.", "Prévoyez un délai de réponse raisonnable au regard de la complexité du besoin.", "Sur LinkProB2B, les documents ne sont visibles que par les membres connectés."] },
    ],
  },
  {
    slug: "choisir-un-prestataire-de-maintenance",
    title: "Choisir un prestataire de maintenance industrielle",
    description: "Points de vigilance pour sélectionner un partenaire de maintenance préventive ou curative.",
    audience: "Demandeurs",
    sections: [
      { heading: "Définir le type de contrat", paragraphs: ["Maintenance préventive planifiée, curative à la demande, contrat avec astreinte : chaque formule implique des engagements différents. Précisez le niveau de service attendu (délai d'intervention, plages horaires, pièces incluses ou non)."] },
      { heading: "Vérifier les capacités", bullets: ["Compétences sur vos équipements et technologies (mécanique, hydraulique, électricité, automatismes…).", "Habilitations et formations du personnel intervenant.", "Zone et délai d'intervention réalistes au regard de votre implantation.", "Assurances professionnelles adaptées.", "Références sur des équipements comparables, que vous pouvez vérifier."] },
      { heading: "Comparer les offres", paragraphs: ["Comparez à périmètre identique : nombre de visites, pièces et consommables, déplacements, rapports d'intervention. Sur LinkProB2B, l'onglet « Comparer » d'une consultation aligne prix, délais et validité des réponses reçues, et vous pouvez noter chaque réponse en interne."] },
    ],
  },
  {
    slug: "repondre-a-une-consultation",
    title: "Répondre efficacement à une consultation privée",
    description: "Méthode pour qualifier une opportunité et construire une réponse convaincante.",
    audience: "Fournisseurs",
    sections: [
      { heading: "Qualifier avant de répondre", bullets: ["Le besoin correspond-il à votre cœur de métier ?", "La localisation et le calendrier sont-ils compatibles avec vos ressources ?", "Les critères de sélection sont-ils à votre avantage ?", "Avez-vous des références comparables à présenter ?"], paragraphs: ["Le pipeline LinkProB2B vous aide à suivre cette qualification : Détectée → Qualifiée → Intérêt manifesté → Réponse en préparation → Réponse envoyée."] },
      { heading: "Construire la réponse", bullets: ["Reformulez le besoin pour montrer que vous l'avez compris.", "Répondez point par point aux critères annoncés.", "Décomposez le prix et précisez ce qui est inclus.", "Indiquez un délai réaliste et la durée de validité de l'offre.", "Joignez les pièces utiles : références, attestations, fiches techniques."] },
      { heading: "Après l'envoi", paragraphs: ["Restez disponible : le demandeur peut vous demander des informations complémentaires via la messagerie. Mettez à jour votre pipeline (discussion, négociation, gagnée ou perdue) pour garder une vision claire de votre activité commerciale."] },
    ],
  },
  {
    slug: "opportunites-externes-et-marches-publics",
    title: "Opportunités externes et marchés publics : comment les lire",
    description: "Ce que signifie une opportunité « externe » sur LinkProB2B et comment y répondre.",
    audience: "Tous",
    sections: [
      { heading: "Deux types d'annonces, toujours distingués", paragraphs: ["Un « Besoin publié sur LinkProB2B » est déposé par une entreprise membre : vous y répondez directement sur la plateforme. Une « Opportunité externe » est référencée depuis une source extérieure (site d'un partenaire, publication officielle) : LinkProB2B n'en est pas l'auteur."] },
      { heading: "Comment répondre à une opportunité externe", bullets: ["Consultez la fiche : source, référence, date de publication et date de dernière vérification sont indiquées.", "Cliquez sur « Consulter l'annonce originale » : les conditions et la candidature se trouvent sur ce site.", "Vérifiez toujours la date limite et les pièces exigées directement sur la source officielle."] },
      { heading: "Nos règles", paragraphs: ["Une source externe n'est référencée qu'après validation de ses conditions de réutilisation. Nous privilégions un résumé rédigé et un lien vers l'annonce originale plutôt qu'une copie intégrale. Si une annonce est retirée ou erronée, signalez-la : elle sera vérifiée et, si besoin, retirée."] },
    ],
  },
  {
    slug: "repondre-appel-d-offres-artisan",
    title: "Répondre à un appel d'offres quand on est artisan ou petite entreprise",
    seoTitle: "Artisan ou petite entreprise : répondre à un appel d'offres",
    description: "Les étapes, en mots simples, pour répondre à un marché public pour la première fois : où trouver les offres, quoi préparer, où déposer.",
    audience: "Fournisseurs",
    sections: [
      { heading: "C'est possible, même seul", paragraphs: ["Les marchés publics ne sont pas réservés aux grandes entreprises. Beaucoup sont découpés en lots (des parties du marché) pour que les petites entreprises puissent répondre à une seule partie. Le dossier se télécharge gratuitement sur le site de l'acheteur."] },
      { heading: "Les 6 étapes", bullets: ["Vérifier que vous pouvez répondre : certifications, chiffre d'affaires minimum, assurances.", "Télécharger le dossier sur le site de l'acheteur, en créant un compte pour être prévenu des changements.", "Poser vos questions avant la date limite des questions, et faire la visite si elle est obligatoire.", "Rassembler les pièces : souvent le DUME (formulaire de candidature en ligne) ou les formulaires DC1 et DC2, un extrait Kbis, les attestations URSSAF et impôts, l'attestation d'assurance.", "Rédiger votre réponse : le mémoire technique (le document où vous expliquez comment vous ferez le travail) et vos prix.", "Déposer en ligne avant la date et l'heure limites : une offre arrivée en retard n'est pas lue."] },
      { heading: "Comment LinkProB2B vous aide", paragraphs: ["Chaque appel d'offres a une fiche en langage simple : ce que veut l'acheteur, les conditions, les pièces, la notation et où déposer. Le bouton « Je postule à cette offre » ouvre un guide étape par étape, avec un planning jusqu'à la date limite."] },
    ],
    faq: [
      { question: "Faut-il payer pour répondre à un marché public ?", answer: "Non. Le dossier se télécharge gratuitement sur le site de l'acheteur et l'offre s'y dépose en ligne." },
      { question: "Il me manque une certification : puis-je quand même répondre ?", answer: "Souvent oui, avec une autre entreprise (groupement) ou en lui confiant une partie du travail (sous-traitance). Lisez les conditions du règlement de la consultation." },
      { question: "Où trouver les appels d'offres de mon métier près de chez moi ?", answer: "Sur LinkProB2B, les appels d'offres publics (BOAMP, TED) sont classés par métier, région et département, mis à jour chaque jour, avec des alertes gratuites par e-mail." },
    ],
  },
  {
    slug: "trouver-un-sous-traitant-ou-un-partenaire",
    title: "Trouver un sous-traitant ou un partenaire pour répondre à un marché",
    seoTitle: "Trouver un sous-traitant ou un partenaire pour un marché",
    description: "Groupement, sous-traitance, disponibilités : comment s'associer à une autre entreprise pour répondre à plusieurs.",
    audience: "Tous",
    sections: [
      { heading: "Deux façons de répondre à plusieurs", bullets: ["Le groupement : plusieurs entreprises répondent ensemble à un même marché. L'une d'elles est le mandataire (elle représente les autres).", "La sous-traitance : vous répondez seul et vous confiez une partie du travail à une autre entreprise, déclarée à l'acheteur."] },
      { heading: "Trouver la bonne entreprise", bullets: ["Cherchez dans l'annuaire par métier et par département.", "Consultez les entreprises disponibles : elles annoncent ce qu'elles peuvent faire, où et à partir de quand.", "Depuis un appel d'offres, le bouton « Trouver un partenaire » publie votre besoin auprès des entreprises du métier dans la zone."] },
      { heading: "Avant de vous engager", bullets: ["Vérifiez les assurances et les qualifications de votre partenaire.", "Mettez par écrit qui fait quoi, et comment le prix est partagé.", "Gardez du temps avant la date limite pour rassembler les pièces des deux entreprises."] },
    ],
    faq: [
      { question: "Quelle différence entre groupement et sous-traitance ?", answer: "En groupement, les entreprises répondent ensemble et signent toutes le marché. En sous-traitance, une seule entreprise signe et confie une partie du travail à une autre, déclarée à l'acheteur." },
      { question: "Comment trouver une entreprise disponible dans mon département ?", answer: "La page « Disponibilités » de LinkProB2B liste les entreprises qui annoncent ce qu'elles peuvent faire, filtrables par métier et par département. Vous leur écrivez par la messagerie." },
    ],
  },
  {
    slug: "mots-des-marches-publics",
    title: "Les mots des marchés publics, expliqués simplement",
    description: "DUME, DC1, Kbis, BPU, DPGF, mémoire technique, accord-cadre… le vocabulaire des appels d'offres traduit en mots de tous les jours.",
    audience: "Tous",
    sections: [
      { heading: "Les documents de l'acheteur", bullets: ["Règlement de la consultation : le document qui fixe les règles (pièces à fournir, notation, date limite).", "Cahier des charges (CCTP) : la description détaillée du travail demandé.", "DCE (dossier de consultation des entreprises) : l'ensemble des documents à télécharger."] },
      { heading: "Les pièces de votre candidature", bullets: ["DUME : formulaire de candidature en ligne.", "DC1 et DC2 : formulaires de candidature (lettre de candidature et présentation de l'entreprise).", "Kbis : extrait d'immatriculation de l'entreprise.", "Attestations URSSAF et fiscales : la preuve que vous êtes à jour de vos cotisations et impôts."] },
      { heading: "Votre offre", bullets: ["Mémoire technique : le document où vous expliquez comment vous ferez le travail.", "BPU (bordereau des prix unitaires) : la liste des prix à l'unité à remplir.", "DPGF (décomposition du prix global et forfaitaire) : le tableau des prix à remplir pour un prix fixe."] },
      { heading: "Les types de marchés", bullets: ["Accord-cadre : contrat de plusieurs années, le travail est commandé au fur et à mesure.", "Bons de commande : les commandes passées au fur et à mesure dans un accord-cadre.", "Lot : une partie du marché, on peut répondre à un seul lot.", "Variante : une autre solution que celle demandée, seulement si l'acheteur l'autorise."] },
    ],
  },
  {
    slug: "annoncer-ses-disponibilites",
    title: "Trouver des clients en annonçant ses disponibilités",
    description: "Une équipe libre le mois prochain ? Annoncez ce que vous pouvez faire, où et quand : les entreprises qui cherchent un prestataire vous écrivent.",
    audience: "Fournisseurs",
    sections: [
      { heading: "Le principe", paragraphs: ["Une disponibilité, c'est l'inverse d'un besoin : au lieu de chercher une entreprise, vous dites ce que la vôtre peut faire. Les entreprises qui cherchent un prestataire dans votre métier et votre zone vous trouvent et vous écrivent par la messagerie."] },
      { heading: "Une bonne annonce", bullets: ["Un titre clair : « Électricien disponible pour vos chantiers à Brest ».", "Ce que vous faites, pour qui, et ce qui vous distingue.", "Votre zone : un département ou toute la France.", "Vos dates : à partir de quand, et jusqu'à quand si vous le savez.", "Vos moyens : nombre d'équipes, matériel."] },
      { heading: "Bon à savoir", bullets: ["C'est gratuit et en ligne tout de suite, pour 60 jours, prolongeable.", "Pas de téléphone ni d'e-mail dans le texte : les échanges passent par la messagerie, vous êtes prévenu par e-mail.", "Vous pouvez annoncer jusqu'à 5 disponibilités en même temps."] },
    ],
  },

  {
    slug: "appels-d-offres-micro-entreprise",
    title: "Répondre à un appel d'offres quand on est micro-entreprise ou artisan seul",
    seoTitle: "Micro-entreprise : comment répondre à un appel d'offres",
    description: "Oui, une micro-entreprise peut gagner des marchés publics. Lesquels viser, quelles pièces préparer, et comment se faire aider pour un premier dossier.",
    audience: "Fournisseurs",
    sections: [
      { heading: "Une petite entreprise peut gagner un marché public", paragraphs: ["Aucune règle n'interdit à une micro-entreprise ou à un artisan seul de répondre. Les acheteurs publics découpent souvent leurs marchés en lots (par métier ou par zone) justement pour que les petites entreprises puissent candidater.", "Ce qui compte : que vous ayez les moyens de faire le travail demandé, dans les délais, et que votre dossier soit complet."] },
      { heading: "Les marchés à viser en premier", bullets: ["Les marchés à procédure adaptée (MAPA) : les montants sont plus petits et les dossiers plus simples.", "Les lots proches de chez vous : l'acheteur apprécie la réactivité d'une entreprise locale.", "Les marchés de votre métier exact, plutôt que des marchés qui demandent plusieurs métiers à la fois.", "Les consultations où le prix compte beaucoup dans la note : une petite structure a souvent moins de frais."] },
      { heading: "Les pièces à préparer une fois pour toutes", bullets: ["Un extrait Kbis ou un avis de situation au répertoire SIRENE de moins de 3 mois.", "L'attestation de vigilance URSSAF de moins de 6 mois et l'attestation de régularité fiscale.", "Votre attestation d'assurance responsabilité civile professionnelle (et décennale pour le bâtiment).", "Les formulaires DC1 et DC2 (ou le DUME), qui présentent votre entreprise.", "Quelques références : chantiers ou prestations déjà réalisés, avec photos si possible."] },
      { heading: "Si le marché est trop gros pour vous", paragraphs: ["Deux solutions : vous associer avec d'autres entreprises (groupement), ou proposer vos services en sous-traitance à l'entreprise qui a gagné le marché. Les entreprises qui remportent des marchés publics cherchent souvent des sous-traitants près des chantiers."] },
      { heading: "Se faire guider", paragraphs: ["Sur LinkProB2B, le bouton « Je postule » de chaque appel d'offres vous guide pièce par pièce : ce que vous avez déjà, ce qui manque, et comment l'obtenir. La recherche des offres et l'inscription sont gratuites."] },
    ],
    faq: [
      { question: "Une micro-entreprise peut-elle répondre à un appel d'offres public ?", answer: "Oui. Aucune taille minimale n'est exigée par la loi. L'acheteur vérifie seulement que vous avez les capacités nécessaires pour réaliser le marché, et il peut fixer des niveaux minimaux de chiffre d'affaires ou d'expérience, indiqués dans l'avis." },
      { question: "Faut-il un chiffre d'affaires minimum ?", answer: "Seulement si l'avis le demande. Quand c'est le cas, le niveau exigé est écrit dans le règlement de consultation. Beaucoup de petits marchés n'en demandent pas." },
      { question: "Que faire si je n'ai pas de références ?", answer: "Présentez vos chantiers ou prestations privés, votre expérience passée de salarié dans le métier, et vos moyens (matériel, qualifications). Une entreprise récente peut être retenue si son offre est claire et complète." },
    ],
  },
  {
    slug: "dc1-dc2-acte-d-engagement",
    title: "DC1, DC2, acte d'engagement : à quoi servent ces formulaires et comment les remplir",
    seoTitle: "DC1, DC2, acte d'engagement : à quoi servent ces formulaires",
    description: "Les trois documents que l'on vous demande presque toujours dans un marché public, expliqués simplement, avec les erreurs à éviter.",
    audience: "Fournisseurs",
    sections: [
      { heading: "Le DC1 : la lettre de candidature", paragraphs: ["Le DC1 dit qui candidate : votre entreprise seule ou un groupement, pour quel marché et quel lot. Vous y déclarez aussi sur l'honneur que vous n'êtes pas dans un cas d'interdiction de soumissionner (condamnations, impôts et cotisations non payés…)."] },
      { heading: "Le DC2 : la présentation de votre entreprise", paragraphs: ["Le DC2 décrit votre entreprise : identité, forme juridique, chiffre d'affaires des dernières années, effectifs, moyens. Il sert à l'acheteur pour vérifier que vous avez la capacité de faire le travail."] },
      { heading: "L'acte d'engagement : votre signature sur le prix", paragraphs: ["L'acte d'engagement (souvent appelé AE ou ATTRI1) est le document par lequel vous vous engagez sur votre offre et votre prix. Une fois signé par l'acheteur, il devient le contrat. Il est en général demandé au candidat retenu, parfois dès la remise de l'offre."] },
      { heading: "Où trouver les formulaires", bullets: ["Les modèles DC1, DC2 et ATTRI1 sont disponibles gratuitement sur le site economie.gouv.fr (rubrique de la Direction des affaires juridiques).", "Certains acheteurs fournissent leur propre modèle dans le dossier de consultation : utilisez alors le leur.", "Le DUME (document unique de marché européen) peut remplacer le DC1 et le DC2."] },
      { heading: "Les erreurs qui font écarter un dossier", bullets: ["Un formulaire non signé quand la signature est exigée.", "Le mauvais numéro de lot.", "Un chiffre d'affaires différent entre le DC2 et vos autres pièces.", "Un acte d'engagement dont le prix ne correspond pas au bordereau des prix."] },
    ],
    faq: [
      { question: "Le DC1 et le DC2 sont-ils obligatoires ?", answer: "Non, ce ne sont pas des formulaires obligatoires en eux-mêmes, mais l'acheteur doit recevoir les informations qu'ils contiennent. La plupart des acheteurs les demandent, ou acceptent le DUME à la place." },
      { question: "Faut-il une signature électronique ?", answer: "Pas toujours. Le règlement de consultation précise si une signature est exigée et sous quelle forme. Pour l'acte d'engagement du candidat retenu, une signature électronique est souvent demandée." },
      { question: "Où télécharger le DC1 et le DC2 ?", answer: "Sur le site du ministère de l'Économie (economie.gouv.fr), gratuitement, en version Word. Vérifiez d'abord si le dossier de consultation contient un modèle propre à l'acheteur." },
    ],
  },
  {
    slug: "sous-traitance-marches-publics",
    title: "Devenir sous-traitant sur un marché public : trouver les entreprises qui gagnent",
    seoTitle: "Devenir sous-traitant sur un marché public : mode d'emploi",
    description: "Les entreprises qui remportent des marchés publics ont souvent besoin de sous-traitants. Comment les identifier, les contacter et être payé directement.",
    audience: "Fournisseurs",
    sections: [
      { heading: "Pourquoi la sous-traitance est une bonne porte d'entrée", paragraphs: ["Répondre seul à un gros marché demande des moyens et des références. Travailler pour l'entreprise qui l'a gagné permet de participer au chantier sans monter un dossier complet, et de se constituer des références publiques."] },
      { heading: "Trouver les entreprises qui gagnent des marchés", bullets: ["Les avis d'attribution sont publics : ils sont publiés au BOAMP et dans les données essentielles des marchés publics (DECP).", "Ils donnent le nom de l'entreprise retenue, l'acheteur, l'objet du marché et la date.", "Sur LinkProB2B, la page Sous-traitance regroupe ces entreprises par département, les plus récentes et les plus faciles à joindre en premier."] },
      { heading: "Comment les contacter", bullets: ["Contactez-les juste après l'attribution : c'est le moment où elles organisent le chantier.", "Présentez un service précis lié au marché (par exemple le nettoyage de fin de chantier pour un marché de travaux).", "Donnez votre zone d'intervention, vos disponibilités et vos assurances."] },
      { heading: "Être payé directement par l'acheteur", paragraphs: ["Pour un marché public, le sous-traitant doit être déclaré à l'acheteur et accepté par lui (formulaire DC4). Au-delà de 600 € TTC, le sous-traitant accepté est payé directement par l'acheteur public : c'est le paiement direct, une vraie sécurité."] },
    ],
    faq: [
      { question: "Comment savoir quelle entreprise a gagné un marché public ?", answer: "En consultant l'avis d'attribution, publié au BOAMP pour les marchés importants, et dans les données essentielles des marchés publics. LinkProB2B regroupe ces résultats par entreprise, par métier et par département." },
      { question: "Qu'est-ce que le formulaire DC4 ?", answer: "C'est la déclaration de sous-traitance. L'entreprise titulaire la remplit pour présenter son sous-traitant à l'acheteur, qui l'accepte et agrée ses conditions de paiement." },
      { question: "Le sous-traitant est-il payé par l'acheteur public ?", answer: "Oui, s'il a été accepté et que le montant sous-traité dépasse 600 € TTC : il bénéficie alors du paiement direct par l'acheteur." },
    ],
  },
  {
    slug: "appels-d-offres-nettoyage",
    title: "Appels d'offres de nettoyage : où les trouver et comment les gagner",
    seoTitle: "Appels d'offres de nettoyage : où les trouver, les gagner",
    description: "Nettoyage de bureaux, de bâtiments publics, de vitres ou de fin de chantier : où sont publiés ces marchés, ce que l'acheteur regarde, et les pièces à préparer.",
    audience: "Fournisseurs",
    sections: [
      { heading: "Qui achète du nettoyage", paragraphs: ["Mairies, intercommunalités, écoles, collèges et lycées, hôpitaux, offices HLM, établissements publics : le nettoyage des locaux est l'un des besoins les plus réguliers des acheteurs publics, et il revient à chaque fin de contrat (souvent tous les 1 à 4 ans)."] },
      { heading: "Ce que l'acheteur regarde", bullets: ["Le prix, souvent calculé à partir d'un nombre d'heures ou de passages.", "Votre méthode : fréquence, organisation des équipes, produits utilisés, contrôle qualité.", "Vos moyens humains : nombre d'agents, encadrement, remplacements en cas d'absence.", "Les produits respectueux de l'environnement, de plus en plus notés."] },
      { heading: "Les pièces à préparer", bullets: ["Les pièces administratives habituelles (Kbis, URSSAF, impôts, assurance).", "Une note méthodologique (mémoire technique) qui décrit votre organisation pour ce site.", "Le bordereau des prix ou la décomposition du prix, rempli avec soin.", "La reprise du personnel : vérifiez si la convention collective de la propreté impose de reprendre les salariés du prestataire précédent."] },
      { heading: "Trouver les offres de votre zone", paragraphs: ["Sur LinkProB2B, la page des appels d'offres de nettoyage et propreté se filtre par région et département, et une alerte gratuite vous envoie chaque matin les nouvelles offres. La page Sous-traitance montre aussi les entreprises qui gagnent des marchés de travaux près de chez vous, à qui proposer le nettoyage de fin de chantier."] },
    ],
    faq: [
      { question: "Où trouver des appels d'offres de nettoyage près de chez moi ?", answer: "Au BOAMP, sur les profils d'acheteurs des collectivités et sur LinkProB2B, qui regroupe ces annonces chaque jour par métier et par département, avec une alerte gratuite par e-mail." },
      { question: "Faut-il reprendre le personnel du précédent prestataire ?", answer: "Souvent oui : la convention collective des entreprises de propreté prévoit, sous conditions, la reprise des salariés affectés au site. L'avis ou le dossier de consultation donne la liste du personnel concerné." },
    ],
  },
  {
    slug: "appels-d-offres-gratuits",
    title: "Trouver des appels d'offres gratuitement : les sources fiables",
    description: "Toutes les annonces de marchés publics sont publiques et gratuites. Voici où les lire, et comment les recevoir sans payer d'abonnement.",
    audience: "Fournisseurs",
    sections: [
      { heading: "Les annonces publiques sont gratuites", paragraphs: ["Les avis de marchés publics doivent être publiés et accessibles à tous. Vous n'avez donc pas besoin de payer pour les lire : ce qui est payant, ce sont les services qui les trient, les expliquent et vous aident à répondre."] },
      { heading: "Les sources officielles", bullets: ["Le BOAMP (boamp.fr) pour les marchés des acheteurs français.", "Le journal officiel de l'Union européenne (TED) pour les marchés les plus importants.", "Les profils d'acheteurs (plateformes de dématérialisation) où l'on télécharge les dossiers.", "Les journaux d'annonces légales pour certains marchés locaux."] },
      { heading: "Les recevoir au même endroit", paragraphs: ["LinkProB2B rassemble chaque jour les annonces du BOAMP et de TED, les classe par métier et par département, et renvoie toujours vers l'annonce officielle. La recherche et une alerte par e-mail sont gratuites."] },
    ],
    faq: [
      { question: "Existe-t-il un site gratuit pour trouver des appels d'offres ?", answer: "Oui : le BOAMP est gratuit et officiel. LinkProB2B est aussi gratuit pour rechercher les offres de votre métier et recevoir une alerte par e-mail, avec des formules payantes pour aller plus loin." },
    ],
  },
];

/** Tous les guides, y compris les comparatifs programmés : pour l'affichage, passer par publishedGuides(). */
export const GUIDES: Guide[] = [...BASE_GUIDES, ...COMPARISONS, ...WEEKLY_COMPARISONS];

const parisDay = (now: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris" }).format(now);

/** Guides déjà parus à cette date. */
export const publishedGuides = (now = new Date()) => GUIDES.filter((g) => !g.publishOn || g.publishOn <= parisDay(now));

/** Un comparatif paraît-il ce jour-là ? L'analyse automatique du jour est alors laissée de côté. */
export const comparisonOfDay = (now = new Date()) => GUIDES.find((g) => g.publishOn === parisDay(now)) ?? null;
