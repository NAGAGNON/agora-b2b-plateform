import "server-only";
import { getDepartments, getOpenCounts, getSectors } from "@/lib/queries/platform";
import { REGIONS, inRegion, regionBySlug, regionByName } from "@/lib/geo";
import type { RawSearchParams } from "@/lib/search-params";
import type { SectorGuide } from "@/content/sector-guides";

/**
 * Pages d'atterrissage SEO de /opportunites :
 *  /opportunites/france · /opportunites/<région> · /opportunites/<département> · /opportunites/<secteur>
 *  /opportunites/<région>/<département> · /opportunites/<région>/<secteur>
 *  /opportunites/<région>/<département>/<secteur> (métier × département : « appels d'offres menuiserie Finistère »)
 * Indexables uniquement avec suffisamment d'opportunités ouvertes (pas de pages vides).
 */
export const MIN_INDEXABLE = 3;

export type Landing = {
  kind: "france" | "region" | "department" | "sector" | "region-sector" | "department-sector" | "specialty";
  /** Filtres imposés par la page (paramètres d'URL de la recherche) */
  fixed: RawSearchParams;
  title: string;
  heading: string;
  intro: string;
  /** Suite de la description Google, après « 312 marchés ouverts » (voir landingDescription) */
  description: string;
  crumbs: { name: string; path: string }[];
  /** Liens vers des sous-pages (départements d'une région, régions…) */
  children?: { name: string; path: string }[];
  /** Titre du bloc de liens (« Par département », « Par métier »…) */
  childrenLabel?: string;
  /** Second bloc de liens (pages voisines) */
  related?: { label: string; links: { name: string; path: string }[] };
  /** Métier de la page quand la recherche couvre tous les métiers (photo, entreprises et alerte affichées) */
  sector?: string;
  /** Conseils propres à la page (qui achète, documents demandés) */
  guide?: SectorGuide;
};

type Specialty = {
  slug: string;
  label: string;
  /** Recherche par mots, 200 signes au plus (limite de la recherche : au-delà, elle serait coupée) */
  q: string;
  what: string;
  /** Les acheteurs classent ces marchés dans plusieurs métiers (courrier : télécoms, déchets…) : chercher partout */
  everySector?: boolean;
  guide?: SectorGuide;
};

/**
 * Spécialités par métier : une page par spécialité, /opportunites/<secteur>/<spécialité>, appels
 * d'offres du secteur filtrés par mots-clés (recherches réelles relevées dans Google). Chaque
 * spécialité a été vérifiée sur les marchés ouverts (assez d'offres, mots-clés sans faux positifs).
 */
export const SPECIALTIES: Record<string, readonly Specialty[]> = {
  informatique: [
    { slug: "developpement-web", label: "Développement web et sites internet", q: '"site internet" OR "site web" OR "application web" OR "développement web"', what: "création et refonte de sites internet, applications web, portails et maintenance de sites" },
    { slug: "logiciel", label: "Logiciels et progiciels", q: "logiciel OR progiciel", what: "édition, intégration, maintenance et évolution de logiciels métier et de progiciels" },
    { slug: "infogerance", label: "Infogérance et maintenance informatique", q: 'infogérance OR "maintenance informatique" OR "support informatique" OR "assistance informatique"', what: "infogérance, support utilisateurs, maintenance du parc et assistance informatique" },
    { slug: "materiel-informatique", label: "Matériel informatique et serveurs", q: '"matériel informatique" OR ordinateurs OR "postes de travail" OR serveurs', what: "fourniture d'ordinateurs, postes de travail, serveurs et équipements informatiques" },
    { slug: "cloud-hebergement", label: "Cloud et hébergement", q: "cloud OR hébergement OR datacenter", what: "hébergement d'applications et de sites, cloud, centres de données" },
    { slug: "reseaux-telecoms", label: "Réseaux et télécoms", q: "réseau OR télécommunications OR téléphonie OR wifi", what: "réseaux informatiques, téléphonie, accès internet, Wi-Fi et télécommunications" },
    { slug: "donnees-ia", label: "Données et intelligence artificielle", q: '"intelligence artificielle" OR données OR data OR décisionnel', what: "systèmes d'information, données, décisionnel et intelligence artificielle" },
    { slug: "licences-logiciels", label: "Licences logicielles", q: 'licences OR "Microsoft 365" OR "Office 365"', what: "acquisition et renouvellement de licences logicielles et d'abonnements bureautiques" },
  ],
  "travaux-btp": [
    { slug: "voirie-reseaux", label: "Voirie et réseaux divers", q: 'voirie OR "réseaux divers" OR VRD OR chaussée', what: "travaux de voirie, réseaux divers (VRD), chaussées et aménagements de surface" },
    { slug: "desamiantage-demolition", label: "Désamiantage et démolition", q: "désamiantage OR démolition OR curage", what: "désamiantage, démolition, curage et déconstruction de bâtiments" },
    { slug: "toiture-couverture", label: "Toiture, couverture et étanchéité", q: "toiture OR couverture OR étanchéité", what: "réfection de toitures, couverture, zinguerie et étanchéité" },
    { slug: "peinture-revetements", label: "Peinture et revêtements", q: 'peinture OR "revêtements de sols" OR revêtements', what: "travaux de peinture, revêtements de sols et muraux" },
    { slug: "menuiserie", label: "Menuiserie", q: "menuiserie OR menuiseries", what: "menuiseries intérieures et extérieures, portes, fenêtres et agencement" },
  ],
  "nettoyage-proprete": [
    { slug: "nettoyage-locaux", label: "Nettoyage de locaux", q: '"nettoyage des locaux" OR "entretien des locaux" OR "nettoyage de bureaux"', what: "nettoyage et entretien de locaux, bureaux et bâtiments publics" },
    { slug: "vitrerie", label: "Vitrerie", q: "vitrerie OR vitres", what: "nettoyage de vitres et de surfaces vitrées" },
    { slug: "deratisation-desinsectisation", label: "Dératisation et désinsectisation", q: "dératisation OR désinsectisation OR nuisibles OR frelons", what: "dératisation, désinsectisation, lutte contre les nuisibles et les frelons" },
  ],
  "restauration-alimentation": [
    { slug: "restauration-collective", label: "Restauration collective", q: '"restauration collective" OR cantine OR repas', what: "restauration collective, cantines scolaires et fourniture de repas" },
    { slug: "traiteur", label: "Traiteur", q: "traiteur OR cocktail OR buffet", what: "prestations de traiteur, cocktails, buffets et réceptions" },
  ],
  "securite-surete": [
    { slug: "gardiennage", label: "Gardiennage et surveillance", q: 'gardiennage OR surveillance OR "agents de sécurité" OR sûreté', what: "gardiennage, surveillance de sites, agents de sécurité et sûreté" },
    { slug: "videoprotection", label: "Vidéoprotection et contrôle d'accès", q: "vidéoprotection OR vidéosurveillance OR \"contrôle d'accès\"", what: "vidéoprotection, vidéosurveillance et contrôle d'accès" },
  ],
  "transport-logistique": [
    { slug: "transport-personnes", label: "Transport de personnes", q: '"transport de personnes" OR "transport scolaire" OR "transport de voyageurs"', what: "transport de personnes, transport scolaire et de voyageurs" },
    { slug: "demenagement", label: "Déménagement", q: 'déménagement OR "transfert de mobilier"', what: "déménagements de bureaux, transferts de mobilier et d'archives" },
    { slug: "marchandises-logistique", label: "Transport de marchandises et logistique", q: 'stockage OR entreposage OR "plateforme logistique" OR "prestations logistiques" OR "transport de marchandises" OR fret OR messagerie OR affrètement OR "transport routier"', what: "transport de marchandises, messagerie, affrètement, stockage et prestations logistiques" },
    {
      slug: "transport-pharmaceutique-sanitaire",
      label: "Transport pharmaceutique et sanitaire",
      q: 'ambulance OR "transport sanitaire" OR "transport de patients" OR "transport de médicaments" OR "produits sanguins" OR "échantillons biologiques" OR "prélèvements biologiques" OR "produits de santé"',
      what: "transport de médicaments, de produits sanguins, d'échantillons biologiques et transport sanitaire de patients",
      guide: {
        buyers: "Surtout les hôpitaux et leurs groupements (GHT), les établissements de santé mentale, l'Établissement français du sang et le service de santé des armées.",
        asked: [
          "Transport de patients : agrément de l'agence régionale de santé (ARS) et autorisation de mise en service des véhicules",
          "Liste des équipages avec leurs diplômes (diplôme d'État d'ambulancier)",
          "Échantillons biologiques : triple emballage conforme à la norme UN 3373 (instruction P650)",
          "Suivi de la température pendant le trajet, souvent demandé pour les médicaments et les produits sanguins",
          "Délais d'enlèvement garantis, parfois la nuit et le week-end",
        ],
        tips: [
          "Ces marchés sont souvent découpés en lots, par site ou par type de transport : vous pouvez répondre à un seul lot.",
          "L'agrément se demande au moins deux mois avant de lancer l'activité : vérifiez-le avant de répondre.",
          "Décrivez votre solution en cas de panne ou de retard : pour un hôpital, la continuité du service passe avant tout.",
        ],
        links: [
          { label: "L'agrément de transport sanitaire (Service-Public)", url: "https://entreprendre.service-public.gouv.fr/vosdroits/F22121" },
          { label: "L'emballage des échantillons biologiques (Institut Pasteur)", url: "https://www.pasteur.fr/fr/sante-publique/CNR/envoi-de-materiel-biologique/envoie-categorie-b" },
        ],
      },
    },
    {
      slug: "coursier-courrier-colis",
      label: "Coursier, courrier et colis",
      q: 'coursier OR "services postaux" OR "transport de colis" OR "courrier et colis" OR "transport des sacoches" OR "collecte du courrier" OR "remise du courrier" OR "affranchissement du courrier"',
      what: "courses, collecte et remise du courrier, affranchissement et transport de colis",
      everySector: true,
      guide: {
        buyers: "Mairies, services des impôts, caisses d'assurance maladie, hôpitaux, armées et grandes écoles : tous ont du courrier et des colis à faire circuler entre leurs sites.",
        asked: [
          "Licence de transport et inscription au registre des transporteurs",
          "Attestation de capacité professionnelle (transport léger pour les véhicules jusqu'à 3,5 tonnes)",
          "Autorisation de l'Arcep pour distribuer du courrier adressé ; elle n'est pas nécessaire pour les colis",
          "Horaires de passage garantis et suivi des remises",
          "Engagement de confidentialité sur les plis transportés",
        ],
        tips: [
          "Les tournées de sacoches entre services d'un même département sont à la portée d'une petite entreprise locale.",
          "Ces marchés durent souvent plusieurs années : calculez votre prix avec le carburant et les remplacements.",
          "Proposez un interlocuteur unique et un numéro direct : c'est simple et cela rassure l'acheteur.",
        ],
        links: [
          { label: "Devenir transporteur de marchandises (Service-Public)", url: "https://entreprendre.service-public.gouv.fr/vosdroits/F31849" },
          { label: "L'autorisation pour distribuer du courrier (Arcep)", url: "https://www.arcep.fr/la-regulation/grands-dossiers-postal-et-colis/le-secteur-postal-et-larcep.html" },
        ],
      },
    },
  ],
};

/** Compatibilité : spécialités de l'informatique */
export const IT_SPECIALTIES = SPECIALTIES.informatique;

function specialtyLanding(sector: { slug: string; label: string }, slug: string): Landing | null {
  const list = SPECIALTIES[sector.slug];
  const sp = list?.find((x) => x.slug === slug);
  if (!list || !sp) return null;
  const label = sp.label.toLowerCase();
  return {
    kind: "specialty",
    fixed: sp.everySector ? { q: sp.q } : { secteur: sector.slug, q: sp.q },
    sector: sector.slug,
    guide: sp.guide,
    title: `Appels d'offres ${label}`,
    heading: `Appels d'offres — ${sp.label}`,
    intro: `Marchés publics et besoins d'entreprises en ${sp.what}, partout en France, mis à jour chaque jour à partir des annonces officielles. Activez une alerte pour recevoir les nouveaux marchés dès leur publication.`,
    description: `en France : ${sp.what}. Acheteurs, dates limites et alerte e-mail gratuite.`,
    crumbs: [
      { name: sector.label, path: `/opportunites/${sector.slug}` },
      { name: sp.label, path: `/opportunites/${sector.slug}/${sp.slug}` },
    ],
    childrenLabel: `Autres spécialités — ${sector.label}`,
    children: list.filter((x) => x.slug !== sp.slug).map((x) => ({ name: x.label, path: `/opportunites/${sector.slug}/${x.slug}` })),
  };
}

/** Nom d'un métier dans les titres Google : les mots que les entreprises tapent (« BTP »), et assez court pour tenir. */
const SEARCH_NAMES: Record<string, string> = {
  "travaux-btp": "BTP et travaux publics",
  "electricite-automatisme": "électricité et automatisme",
  informatique: "informatique",
  formation: "formation",
};
export const searchName = (s: { slug: string; label: string }) => SEARCH_NAMES[s.slug] ?? s.label.toLowerCase();

/** Spécialités d'un métier, en une phrase d'introduction (mots réellement cherchés : « stockage », « traiteur »…). */
function specialtyList(sector: string): string {
  const list = SPECIALTIES[sector];
  return list ? ` ${list.map((x, i) => (i ? x.label.charAt(0).toLowerCase() + x.label.slice(1) : x.label)).join(", ")} : ouvrez un marché pour voir l'acheteur, le lieu et la date limite.` : "";
}

/** « dans le Finistère (29) », « en Gironde (33) »… : forme simple et neutre « dans le département X (code) ». */
const inDep = (d: { name: string; code: string }) => `${d.name} (${d.code})`;

export async function resolveLanding(slug: string, sub?: string, third?: string): Promise<Landing | null> {
  const [sectors, departments, count] = await Promise.all([getSectors(), getDepartments(), getOpenCounts()]);
  const region = regionBySlug(slug);
  if (third) {
    // Métier × département : /opportunites/<région>/<département>/<secteur>
    const dep = region && departments.find((d) => d.slug === sub && d.region === region.name);
    const sector = sectors.find((s) => s.slug === third);
    if (!region || !dep || !sector) return null;
    const label = sector.label.toLowerCase();
    const depPath = `/opportunites/${region.slug}/${dep.slug}`;
    const otherSectors = sectors.filter((s) => s.slug !== sector.slug && count("department_sector", `${dep.code}|${s.slug}`) > 0);
    const nearby = departments.filter((d) => d.region === region.name && d.code !== dep.code && count("department_sector", `${d.code}|${sector.slug}`) > 0);
    return {
      kind: "department-sector",
      fixed: { departement: dep.code, secteur: sector.slug },
      title: `Appels d'offres ${searchName(sector)} — ${inDep(dep)}`,
      heading: `Appels d'offres ${sector.label.toLowerCase()} — ${inDep(dep)}`,
      intro: `Appels d'offres, marchés publics et besoins d'entreprises en ${label} dans le département ${inDep(dep)}, mis à jour chaque jour. Activez une alerte pour recevoir les nouveaux marchés dès leur publication.`,
      description: `en ${searchName(sector)} dans le département ${inDep(dep)} : acheteurs, lieux et dates limites. Alerte e-mail gratuite, mise à jour chaque jour.`,
      crumbs: [
        { name: region.name, path: `/opportunites/${region.slug}` },
        { name: dep.name, path: depPath },
        { name: sector.label, path: `${depPath}/${sector.slug}` },
      ],
      childrenLabel: `Autres métiers — ${inDep(dep)}`,
      children: otherSectors.map((s) => ({ name: s.label, path: `${depPath}/${s.slug}` })),
      related: nearby.length
        ? { label: `${sector.label} dans les départements voisins`, links: nearby.map((d) => ({ name: inDep(d), path: `/opportunites/${region.slug}/${d.slug}/${sector.slug}` })) }
        : undefined,
    };
  }
  if (sub) {
    // Spécialité d'un métier : /opportunites/<secteur>/<spécialité>
    if (SPECIALTIES[slug]) {
      const sector = sectors.find((x) => x.slug === slug);
      return sector ? specialtyLanding(sector, sub) : null;
    }
    if (!region) return null;
    const dep = departments.find((d) => d.slug === sub && d.region === region.name);
    if (dep) return departmentLanding(dep, region.slug, sectors, count);
    const sector = sectors.find((s) => s.slug === sub);
    if (!sector) return null;
    const deps = departments.filter((d) => d.region === region.name && count("department_sector", `${d.code}|${sector.slug}`) > 0);
    return {
      kind: "region-sector",
      fixed: { region: region.slug, secteur: sector.slug },
      title: `Appels d'offres ${searchName(sector)} ${inRegion(region.name)}`,
      heading: `Appels d'offres ${sector.label.toLowerCase()} — ${region.name}`,
      intro: `Appels d'offres, consultations et besoins d'entreprises en ${sector.label.toLowerCase()} dans la région ${region.name}.${specialtyList(sector.slug)}`,
      description: `en ${searchName(sector)} ${inRegion(region.name)} : acheteurs, lieux et dates limites, par département. Alerte e-mail gratuite, mise à jour chaque jour.`,
      crumbs: [{ name: region.name, path: `/opportunites/${region.slug}` }, { name: sector.label, path: `/opportunites/${region.slug}/${sector.slug}` }],
      childrenLabel: "Par département",
      children: deps.map((d) => ({ name: inDep(d), path: `/opportunites/${region.slug}/${d.slug}/${sector.slug}` })),
    };
  }
  if (slug === "france") {
    return {
      kind: "france",
      fixed: {},
      title: "Appels d'offres et marchés publics en France",
      heading: "Appels d'offres partout en France",
      intro: "Appels d'offres, marchés publics, consultations et besoins d'entreprises dans toutes les régions, métropole et outre-mer.",
      description: "partout en France : appels d'offres publics (BOAMP, TED), consultations et besoins d'entreprises, par région, département et secteur.",
      crumbs: [{ name: "France", path: "/opportunites/france" }],
      children: REGIONS.map((r) => ({ name: r.name, path: `/opportunites/${r.slug}` })),
    };
  }
  // Une région partage parfois son nom avec un département d'outre-mer : la région prime.
  if (region) {
    return {
      kind: "region",
      fixed: { region: region.slug },
      title: `Appels d'offres ${inRegion(region.name)}`,
      heading: `Appels d'offres ${inRegion(region.name)}`,
      intro: `Appels d'offres, marchés publics, consultations et besoins d'entreprises dans la région ${region.name}.`,
      description: `${inRegion(region.name)} : appels d'offres publics et besoins d'entreprises, par département et par métier. Alerte e-mail gratuite chaque jour.`,
      crumbs: [{ name: region.name, path: `/opportunites/${region.slug}` }],
      children: departments.filter((d) => d.region === region.name).map((d) => ({ name: `${d.name} (${d.code})`, path: `/opportunites/${region.slug}/${d.slug}` })),
    };
  }
  const sector = sectors.find((s) => s.slug === slug);
  if (sector) {
    return {
      kind: "sector",
      fixed: { secteur: sector.slug },
      title: `Appels d'offres ${searchName(sector)} en France`,
      heading: `Appels d'offres — ${sector.label}`,
      intro: `Besoins publiés par des entreprises et marchés publics référencés dans le secteur ${sector.label.toLowerCase()}, partout en France.${specialtyList(sector.slug)}`,
      description: `en ${searchName(sector)}, partout en France : acheteurs, lieux et dates limites. Alerte e-mail gratuite, mise à jour chaque jour.`,
      crumbs: [{ name: sector.label, path: `/opportunites/${sector.slug}` }],
      children: REGIONS.map((r) => ({ name: r.name, path: `/opportunites/${r.slug}/${sector.slug}` })),
      ...(SPECIALTIES[sector.slug]
        ? { related: { label: "Par spécialité", links: SPECIALTIES[sector.slug].map((x) => ({ name: x.label, path: `/opportunites/${sector.slug}/${x.slug}` })) } }
        : {}),
    };
  }
  const dep = departments.find((d) => d.slug === slug);
  if (dep) return departmentLanding(dep, regionByName(dep.region)?.slug ?? null, sectors, count);
  return null;
}

function departmentLanding(
  dep: { code: string; name: string; slug: string; region: string },
  regionSlug: string | null,
  sectors: { slug: string; label: string }[],
  count: (dimension: string, key: string) => number,
): Landing {
  const withOpps = regionSlug ? sectors.filter((s) => count("department_sector", `${dep.code}|${s.slug}`) > 0) : [];
  return {
    kind: "department",
    fixed: { departement: dep.code },
    title: `Appels d'offres ${dep.name} (${dep.code})`,
    heading: `Appels d'offres dans le département ${dep.name}`,
    intro: `Besoins publiés par des entreprises et marchés publics référencés dans le département ${dep.name} (${dep.code}).`,
    description: `dans le département ${dep.name} (${dep.code}) : appels d'offres publics et besoins d'entreprises, par métier. Alerte e-mail gratuite chaque jour.`,
    crumbs: [
      ...(regionSlug ? [{ name: dep.region, path: `/opportunites/${regionSlug}` }] : []),
      { name: dep.name, path: regionSlug ? `/opportunites/${regionSlug}/${dep.slug}` : `/opportunites/${dep.slug}` },
    ],
    childrenLabel: "Par métier",
    children: withOpps.map((s) => ({ name: s.label, path: `/opportunites/${regionSlug}/${dep.slug}/${s.slug}` })),
  };
}

/** Sujet d'une page d'atterrissage, sans « Appels d'offres » ni « Opportunités » (« Île-de-France », « Var »…). */
export function landingSubject(heading: string): string {
  const s = heading.replace(/^(Opportunités (B2B )?|Appels d'offres )(partout en |dans le département |en |à |— )?/, "");
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/**
 * Titre de page d'atterrissage qui donne envie de cliquer : le mot-clé, l'année et le nombre d'offres
 * ouvertes (« Appels d'offres en Bretagne 2026 : 412 marchés ouverts »), dans la limite de 65 signes.
 */
export function landingTitle(base: string, total: number, now = new Date()): string {
  const year = now.getFullYear();
  const n = new Intl.NumberFormat("fr-FR").format(total).replace(/\u202f/g, " ");
  const full = `${base} ${year} : ${n} marché${total > 1 ? "s" : ""} ouvert${total > 1 ? "s" : ""}`;
  if (total >= 2 && full.length <= 65) return full;
  // Métier au nom long : « en France » laisse la place au nombre de marchés, qui donne envie de cliquer
  const short = `${base.replace(/ en France$/, "")} ${year} : ${n} marché${total > 1 ? "s" : ""} ouvert${total > 1 ? "s" : ""}`;
  if (total >= 2 && short.length <= 65) return short;
  return `${base} ${year}`.length <= 65 ? `${base} ${year}` : base;
}

/**
 * Description Google d'une page d'atterrissage : le nombre de marchés ouverts d'abord (vérifiable sur la page),
 * puis ce qu'on y trouve. Sans marché ouvert, aucun chiffre n'est annoncé.
 */
export function landingDescription(rest: string, total: number): string {
  if (total < 2) return `Marchés publics et appels d'offres ${rest}`;
  const n = new Intl.NumberFormat("fr-FR").format(total).replace(/\u202f/g, " ");
  return `${n} marchés ouverts ${rest}`;
}
