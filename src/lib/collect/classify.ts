import { normalizeText } from "@/lib/collect/normalize";

/**
 * Classification sectorielle explicable :
 *  1. par code CPV (vocabulaire commun des marchés publics) lorsqu'il est fourni ;
 *  2. sinon par mots-clés dans l'objet et les descripteurs.
 * Les règles sont ordonnées du plus spécifique au plus général.
 */
const CPV_RULES: [prefix: string, sector: string][] = [
  ["7934", "communication-evenementiel"],
  ["79416", "communication-evenementiel"],
  ["7995", "communication-evenementiel"],
  ["7996", "communication-evenementiel"],
  ["66", "assurances-finance"],
  ["77", "espaces-verts"],
  ["555", "restauration-alimentation"],
  ["553", "restauration-alimentation"],
  ["15", "restauration-alimentation"],
  ["4533", "batiment-technique"],
  ["4531", "electricite-automatisme"],
  ["7273", "cybersecurite"],
  ["79711", "securite-surete"],
  ["79713", "securite-surete"],
  ["79714", "securite-surete"],
  ["35", "securite-surete"],
  ["5071", "batiment-technique"],
  ["5073", "batiment-technique"],
  ["5070", "batiment-technique"],
  ["5053", "maintenance-industrielle"],
  ["5051", "maintenance-industrielle"],
  ["505", "maintenance-industrielle"],
  ["5031", "informatique"],
  ["5032", "informatique"],
  ["5033", "telecoms"],
  ["5034", "telecoms"],
  ["501", "transport-logistique"],
  ["50", "maintenance-industrielle"],
  ["3171", "electricite-automatisme"],
  ["3168", "electricite-automatisme"],
  ["4296", "electricite-automatisme"],
  ["4290", "maintenance-industrielle"],
  ["42", "fournitures-industrielles"],
  ["43", "fournitures-industrielles"],
  ["44", "fournitures-industrielles"],
  ["31", "electricite-automatisme"],
  ["38", "fournitures-industrielles"],
  ["18143", "fournitures-industrielles"],
  ["45", "travaux-btp"],
  ["09", "energie"],
  ["65", "energie"],
  ["7131", "energie"],
  ["713", "ingenierie-etudes"],
  ["712", "ingenierie-etudes"],
  ["71", "ingenierie-etudes"],
  ["72", "informatique"],
  ["48", "informatique"],
  ["302", "informatique"],
  ["30", "informatique"],
  // 641 : poste et courrier (collecte, colis, distribution) ; 642 et suivants : téléphone et internet
  ["641", "transport-logistique"],
  ["64", "telecoms"],
  ["32", "telecoms"],
  ["909", "nettoyage-proprete"],
  ["905", "dechets-environnement"],
  ["904", "dechets-environnement"],
  ["90", "nettoyage-proprete"],
  ["80", "formation"],
  ["794", "conseil"],
  ["793", "conseil"],
  ["79", "services-aux-entreprises"],
  ["60", "transport-logistique"],
  ["63", "transport-logistique"],
  ["34", "transport-logistique"],
];

/**
 * Courrier et colis : collecte, remise, affranchissement, coursiers. « Collecte » seule désigne les déchets.
 * Écartés : l'impression et la mise sous pli, les logiciels et le matériel de courrier, la « remise des plis » (date limite).
 */
const MAIL =
  /^(?!.*\b(impression|editions?|editique|numerisation|logiciels?|progiciels?|solutions?|materiels?|equipements?|mobiliers?|machines?)\b)(?=.*(\b(services? posta(l|ux)|coursiers?|transports? (de|des) sacoches|sacoches?( \w+){0,3} courriers?)\b|\b(collecte|remise(?! des? (offres?|plis|candidatures?|dossiers?))|acheminement|transports?|affranchissement)( \w+){0,8} courriers?\b|\bcourriers?( \w+){0,8} (collecte|remise(?! des? (offres?|plis|candidatures?|dossiers?))|affranchissement)\b|\b(collecte|remise)( \w+){0,4} affranchissement\b|\baffranchissement( \w+){0,4} (collecte|remise)\b))/;

const KEYWORD_RULES: [RegExp, string][] = [
  [/\b(titres? restaurants?|cheques? (d accompagnement|emploi|vacances|cadeaux?))\b/, "services-aux-entreprises"],
  [/\b(assurances?|mutuelles?|courtage)\b/, "assurances-finance"],
  [MAIL, "transport-logistique"],
  // Ajouts du 25/11 (offres restées sans métier) : expressions précises, avant les règles générales
  [/\b(videos?|audiovisuel\w*|films?|festivals?|spectacles?|direction artistique|scenographie|expositions?|animations? (culturelles?|estivales?)|sites? (internet|web))\b/, "communication-evenementiel"],
  [/\b(numerisation|ocerisation|archivage|archives|gestion documentaire|traduction|interpretariat|conciergerie|standard telephonique)\b/, "services-aux-entreprises"],
  [/\b(etudes? (hydrologiques?|hydrauliques?|geotechniques?|de sols|environnementales?)|analyses? (de|des) (polluants|eaux?|sols?|air)|prelevements?|topographi\w*|bathymetri\w*|etudes? de (lutte|faisabilite|ruissellement)|laboratoire)\b/, "ingenierie-etudes"],
  [/\b(deneigement|viabilite hivernale|milieux aquatiques|cours d eau|berges|rivieres?)\b/, "espaces-verts"],
  [/\b(signalisation (horizontale|verticale|routiere)|enrobes?|chaussees?|restructuration|extension d un (batiment|college|groupe scolaire))\b/, "travaux-btp"],
  [/\b(nettoyage|vitrerie|entretien des locaux|menage|proprete des locaux)\b/, "nettoyage-proprete"],
  // Déchets : rubrique à part, pour que « Nettoyage et propreté » ne contienne que du nettoyage
  [/\b(collecte|recyclage|valorisation des dechets|biodechets|dechets?|ordures|decheteries?|bennes?|compostage|boues)\b/, "dechets-environnement"],
  [/\b(mobiliers?|fournitures (scolaires|de bureau|administratives))\b/, "fournitures-industrielles"],
  [/\b(transports? (sanitaires?|scolaires?|de personnes)|navettes?)\b/, "transport-logistique"],
  [/\b(enquetes?|etude de marche|accompagner)\b/, "conseil"],
  [/\b(espaces? verts?|espaces? naturels?|paysag\w*|elagage|fauchage|tonte|arbres?)\b/, "espaces-verts"],
  [/\b(restauration (collective|scolaire)|repas|denrees|produits alimentaires|traiteur)\b/, "restauration-alimentation"],
  [/\b(publicite|evenementiel|reportages?|photographi\w*|imprimerie|impression|signaletique|graphisme|reseaux sociaux|communication)\b/, "communication-evenementiel"],
  [/\b(cyber|securite (des )?systemes? d information|ssi|pentest|intrusion|soc)\b/, "cybersecurite"],
  [/\b(gardiennage|surveillance humaine|securite incendie|ssiap|videoprotection|videosurveillance|controle d acces|alarme)\b/, "securite-surete"],
  [/\b(nettoyage|proprete|entretien des locaux|hygiene|deratisation)\b/, "nettoyage-proprete"],
  [/\b(formation|habilitation|caces|sst)\b/, "formation"],
  [/\b(automate|automatisme|instrumentation|electricite industrielle|armoire electrique|haute tension|basse tension|courants? faibles?|electricite travaux|asi)\b/, "electricite-automatisme"],
  // Logiciels et parcs informatiques : leur maintenance n'est pas de la maintenance industrielle
  [/\b(maintenance (applicative|informatique|logicielle)|tma|logiciels?|progiciels?|materiels? informatiques?)\b/, "informatique"],
  [/\b(maintenance|depannage|entretien preventif|maintenance preventive|maintenance corrective|compresseur|pompes?|groupe electrogene|ascenseurs?)\b/, "maintenance-industrielle"],
  [/\b(chauffage|climatisation|ventilation|cvc|plomberie|genie climatique|multitechnique)\b/, "batiment-technique"],
  [/\b(energie|photovoltaique|chaufferie|eclairage public|electricite (fourniture|acheminement)|gaz naturel)\b/, "energie"],
  [/\b(usinage|chaudronnerie|soudure|tolerie|mecanique|fabrication)\b/, "sous-traitance-industrielle"],
  [/\b(maitrise d oeuvre|bureau d etudes|etudes? techniques?|diagnostic|controle technique|assistance a maitrise d ouvrage|amo|ingenierie)\b/, "ingenierie-etudes"],
  [/\b(logiciel|informatique|infogerance|serveurs?|postes? de travail|progiciel|applicatif|cloud|licences?)\b/, "informatique"],
  [/\b(telecom|telephonie|fibre optique|reseau radio|radiocommunication|wifi)\b/, "telecoms"],
  [/\b(gestion|exploitation)\b.*\bgens du voyage\b|\bgens du voyage\b.*\bgestion\b/, "services-aux-entreprises"],
  [/\b(transport|logistique|demenagement|messagerie|vehicules?|carburant|(?<!gens du )voyages?)\b/, "transport-logistique"],
  // « Fourniture et livraison de papeterie » : un marché de fournitures, pas de transport
  [/\b(fournitures?|achats?|acquisitions?)\b.*\blivraisons?\b/, "fournitures-industrielles"],
  [/\blivraisons?\b/, "transport-logistique"],
  [/\b(gros oeuvre|maconnerie|genie civil|terrassement|voirie|tous corps d etat|couverture|etancheite|menuiseries?|metallerie|serrurerie|demolition|reseaux humides|assainissement|eau potable|canalisations?|digues?|ouvrages? d (art|infrastructure)|construction|rehabilitation|renovation|amenagement|travaux)\b/, "travaux-btp"],
  [/\b(fourniture|equipements?|materiels?|outillage|pieces detachees|epi)\b/, "fournitures-industrielles"],
  [/\b(conseil|audit|accompagnement)\b/, "conseil"],
];

export type Classification = { sector: string | null; rule: string | null };

export function classifySector(cpv: string[], text: string): Classification {
  for (const code of cpv.map((c) => c.replace(/\D/g, ""))) {
    if (code.length < 2) continue;
    const rule = CPV_RULES.find(([prefix]) => code.startsWith(prefix));
    if (rule) return { sector: rule[1], rule: `cpv:${rule[0]}` };
  }
  const t = normalizeText(text);
  for (const [re, sector] of KEYWORD_RULES) if (re.test(t)) return { sector, rule: `mot-cle:${sector}` };
  return { sector: null, rule: null };
}

/** Mots-clés indexables extraits des descripteurs fournis par la source. */
export function extractKeywords(values: string[], max = 10): string[] {
  const out: string[] = [];
  for (const v of values) {
    const s = v.trim().slice(0, 60);
    if (s && !out.some((x) => x.toLowerCase() === s.toLowerCase())) out.push(s);
    if (out.length >= max) break;
  }
  return out;
}
