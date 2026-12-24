import { escapeHtml } from "@/lib/email/templates";
import { clip, formatDate } from "@/lib/format";
import { prettyCity, prettyName, sentenceCase } from "@/lib/outreach/names";
import { FOLLOW_UPS, ONLY_ONE } from "@/lib/outreach/sequence";

/**
 * Prospection de LinkProB2B pour elle-même : e-mails courts, écrits comme un message personnel (même méthode que les
 * campagnes des clients). Un vrai marché ouvert dans le métier de l'entreprise, un seul message sans lien,
 * puis le lien seulement si elle répond (relances coupées, voir sequence.ts). Aucun prix ni gratuité annoncés : l'offre payante démarre le 15 janvier 2027.
 */
export type OwnStep = 1 | 2 | 3 | 4;

/** Métier de l'entreprise d'après son code d'activité : pour l'objet (« Marché de nettoyage ») et pour la phrase. */
const TRADES: [RegExp, { subject: string; work: string }][] = [
  [/^81\.21/, { subject: "de nettoyage", work: "le nettoyage" }],
  [/^43\.22B/, { subject: "de chauffage", work: "le chauffage et la climatisation" }],
  [/^43\.22A/, { subject: "de plomberie", work: "la plomberie et le chauffage" }],
  [/^43\.21/, { subject: "d'électricité", work: "l'électricité" }],
  [/^43\.32A/, { subject: "de menuiserie", work: "la menuiserie" }],
  [/^43\.32B/, { subject: "de serrurerie et métallerie", work: "la serrurerie et la métallerie" }],
  [/^43\.91A/, { subject: "de charpente", work: "la charpente" }],
  [/^43\.91B/, { subject: "de couverture", work: "la couverture" }],
  [/^43\.99C/, { subject: "de maçonnerie", work: "la maçonnerie" }],
  [/^43\.31/, { subject: "de plâtrerie", work: "la plâtrerie" }],
  [/^43\.34/, { subject: "de peinture", work: "la peinture" }],
  [/^43\.33/, { subject: "de revêtement de sols", work: "les revêtements de sols" }],
  [/^43\.29A/, { subject: "d'isolation", work: "l'isolation" }],
  [/^81\.30/, { subject: "d'espaces verts", work: "les espaces verts" }],
  [/^45\.20/, { subject: "d'entretien de véhicules", work: "l'entretien des véhicules" }],
  [/^71\.11/, { subject: "de maîtrise d'œuvre", work: "l'architecture" }],
  [/^78\.20/, { subject: "d'intérim", work: "l'intérim" }],
  [/^80\.10/, { subject: "de sécurité", work: "la sécurité" }],
  [/^(62\.|95\.11)/, { subject: "informatique", work: "l'informatique" }],
  [/^49\.3/, { subject: "de transport de personnes", work: "le transport de personnes" }],
  [/^49\.42/, { subject: "de déménagement", work: "le déménagement" }],
  [/^(49\.41|52\.29|53\.)/, { subject: "de transport", work: "le transport" }],
];
export const ownTrade = (naf: string | null | undefined) => TRADES.find(([re]) => re.test(naf ?? ""))?.[1] ?? null;

/** Mots courants des noms d'acheteurs publics, écrits en minuscules et avec leurs accents. */
const PUBLIC_WORDS: Record<string, string> = Object.fromEntries(
  "commune ville mairie métropole communauté région caisse chambre département conseil syndicat centre ministère service commissariat lycée parc domaine musée université agence office établissement hôpital institut départemental départementale régional régionale municipal municipale communal communale intercommunal intercommunale agglomération urbaine communes mixte hospitalier hospitalière universitaire public publique naturel national nationale général générale"
    .split(" ")
    .map((w) => [w.normalize("NFD").replace(/[\u0300-\u036f]/g, ""), w]),
);
const LITTLE = new Set(["de", "du", "des", "la", "le", "les", "et", "en", "sur", "sous", "au", "aux"]);
/** « Conseil Departemental De La Creuse » → « conseil départemental de la Creuse », « Ville d'ANNECY » → « ville d'Annecy » */
function tidyPublicName(name: string): string {
  return name
    .split(" ")
    .map((w) => {
      const [, pre = "", core = w] = /^([dl]['’])?(.+)$/i.exec(w) ?? [];
      const plain = core.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
      const out = LITTLE.has(plain)
        ? plain
        : (PUBLIC_WORDS[plain] ??
          (core.length > 3 && core === core.toUpperCase() ? core.toLowerCase().replace(/(^|[-'’])(\p{L})/gu, (_, a: string, l: string) => a + l.toUpperCase()) : core));
      return pre.toLowerCase() + out;
    })
    .join(" ");
}

/** « ST ETIENNE DE MONTLUC » → « Saint Etienne de Montluc », « MARSEILLE 15EME » → « Marseille » */
export function cityName(raw: string | null | undefined): string {
  return prettyCity((raw ?? "").replace(/\s+(cedex.*|\d+\s*(er|e|[èe]me)?)$/i, ""))
    .replace(/(^|[\s-])St(?=[\s-])/g, "$1Saint")
    .replace(/(^|[\s-])Ste(?=[\s-])/g, "$1Sainte")
    .replace(/ (De|Du|Des|La|Le|Les|Et|En|Sur|Sous|Au|Aux)(?= )/g, (m) => m.toLowerCase());
}

/** « COMMUNE DE HEM » → « la commune de Hem », « Vendée Habitat » → « Vendée Habitat ». */
export function buyerWithArticle(raw: string): string {
  const name = prettyName(raw.split(/\s+[-:–]\s+/)[0].replace(/\s*\(\s*\d{2,3}\s*\)/g, "").replace(/\s+/g, " ").replace(/^cc\s+/i, "Communauté de communes ").replace(/^maire(?=\s)/i, "Mairie").trim());
  if (/^(sdis|chu|chru|ccas|sivom|crous)\s/i.test(name)) return `le ${name.replace(/^\S+/, (w) => w.toUpperCase())}`;
  const start = /^(commune|ville|mairie|m[ée]tropole|communaut[ée]|r[ée]gion|caisse|chambre)(?![\p{L}])/iu.test(name)
    ? "la "
    : /^(d[ée]partement|conseil|syndicat|centre|minist[èe]re|service|commissariat|lyc[ée]e|parc|domaine|mus[ée]e)(?![\p{L}])/iu.test(name)
      ? "le "
      : /^(universit[ée]|agence|office|[ée]tablissement|h[ôo]pital|institut)(?![\p{L}])/iu.test(name)
        ? "l'"
        : null;
  return start ? `${start}${tidyPublicName(name)}` : name;
}

/** « à Lyon », « au Mans », « aux Ulis » */
export function atCity(raw: string | null | undefined): string {
  const c = cityName(raw);
  if (!c) return "";
  if (/^le\s/i.test(c)) return `au ${c.slice(3)}`;
  if (/^les\s/i.test(c)) return `aux ${c.slice(4)}`;
  return `à ${c}`;
}

/** Intitulé du marché : espaces et numéro de référence retirés, première lettre en majuscule, longueur limitée. */
export function marketTitle(raw: string): string {
  const t = sentenceCase(raw.replace(/^\s*(?:march[ée]\s+)?n°\s*\S+\s*[-:]\s*/i, "")).replace(/[«»"]/g, "").replace(/\s+[–—-]\s+/g, ", ").replace(/[\s.;,:]+$/, "")
    .replace(/(?<![\p{L}])([dl]['’])\s+(?=\p{L})/giu, "$1")
    // Sigles du métier abîmés par la source, et ville en capitales au milieu d'un texte normal (« la Ville d'ANNECY »)
    .replace(/\b(cvc|vmc|ecs)\b/gi, (m) => m.toUpperCase())
    .replace(/(?<=\b(?:de|à|d['’])\s?)\p{Lu}{5,}(?![\p{L}])/gu, (m) => m.charAt(0) + m.slice(1).toLowerCase());
  return clip(t.charAt(0).toUpperCase() + t.slice(1), 140);
}

export type OwnEmailInput = {
  step: OwnStep;
  companyName: string;
  city: string | null;
  naf: string | null;
  market: { title: string; buyer: string; deadline: string | null };
  /** Lien suivi vers l'annonce, et l'adresse affichée à la place */
  link: string;
  displayLink: string;
  unsubscribeUrl: string;
  dataSource: string;
  sender: string[];
};

export const OWN_SIGNER = "Guy-Roland";

export function renderOwnEmail(i: OwnEmailInput): { subject: string; html: string; text: string; senderName: string } {
  const trade = ownTrade(i.naf);
  const title = marketTitle(i.market.title);
  const buyer = buyerWithArticle(i.market.buyer);
  const Buyer = buyer.charAt(0).toUpperCase() + buyer.slice(1);
  const until = i.market.deadline ? formatDate(i.market.deadline) : null;
  const them = `l'entreprise ${prettyName(i.companyName.replace(/^entreprise\s+/i, ""))}`;
  const where = atCity(i.city);
  const why = [trade ? `vous travaillez dans ${trade.work}` : null, where ? `vous êtes ${where}` : null].filter(Boolean);
  const lines: (string | { link: string })[] =
    i.step === 1
      ? [
          "Bonjour,",
          `${Buyer} cherche en ce moment une entreprise pour ce marché : « ${title} ».${until ? ` Les réponses sont attendues jusqu'au ${until}.` : ""}`,
          why.length ? `J'ai pensé à ${them}, parce que ${why.join(" et que ")}.` : `J'ai pensé à ${them}.`,
          "Je travaille chez LinkProB2B. Nous repérons les marchés publics ouverts et nous aidons les petites entreprises à y répondre.",
          "Voulez-vous que je vous envoie l'annonce ? Répondez-moi simplement, même en un mot.",
        ]
      : i.step === 2
        ? [
            "Bonjour,",
            `Je reviens vers vous au sujet du marché « ${title} ».${until ? ` Il est encore ouvert, jusqu'au ${until}.` : ""}`,
            "Voici l'annonce :",
            { link: i.link },
            "Un compte vous sera demandé pour lire le détail. Ensuite, si vous voulez répondre, nous vous guidons étape par étape.",
            "Et si vous préférez, posez-moi vos questions en répondant à ce message.",
          ]
        : i.step === 3
          ? [
              "Bonjour,",
              "Je ne veux pas encombrer votre boîte, c'est donc mon dernier message.",
              `Si le marché « ${title} » vous intéresse, l'annonce reste ici${until ? ` jusqu'au ${until}` : ""} :`,
              { link: i.link },
            ]
          : [
              "Bonjour,",
              "Merci pour votre réponse ! Voici l'annonce :",
              { link: i.link },
              `Un compte vous sera demandé pour lire le détail. Vous verrez ce que demande l'acheteur et les documents à préparer${until ? `, à envoyer avant le ${until}` : ""}.`,
              "Si vous avez une question, répondez-moi ici.",
            ];
  const sig = ["Bonne journée,", OWN_SIGNER, "LinkProB2B"];
  const place = cityName(i.city);
  // Objet court et concret : le métier et l'acheteur ; acheteur au nom trop long : le département de l'entreprise
  const who = buyer.replace(/^(la |le |l')/, "");
  const kind = `Marché ${trade?.subject ?? "public"}`;
  const base = `${kind}, ${who}`.length <= 60 ? `${kind}, ${who}` : `${kind} dans votre département`;
  const subject = i.step === 1 ? base : `Re: ${base}`;
  const foot = [
    `Vous recevez ce message car l'activité de ${them}${place ? ` et sa ville (${place})` : ""} correspondent à ce marché.${FOLLOW_UPS || i.step > 1 ? "" : ` ${ONLY_ONE}`}`,
    i.dataSource,
    ...i.sender,
  ];
  const P = (t: string) => `<p style="margin:0 0 14px">${escapeHtml(t).replace(/« /g, "«&nbsp;").replace(/ »/g, "&nbsp;»")}</p>`;
  const body =
    lines.map((l) => (typeof l === "string" ? P(l) : `<p style="margin:0 0 14px"><a href="${escapeHtml(l.link)}" style="color:#1a56db">${escapeHtml(i.displayLink)}</a></p>`)).join("") +
    `<p style="margin:0 0 14px">${sig.map(escapeHtml).join("<br>")}</p>`;
  const html = `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(subject)}</title></head><body style="margin:0;padding:16px;background:#ffffff"><div style="max-width:560px;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:22px;color:#1f2937">${body}<p style="margin:28px 0 8px;font-size:13px;line-height:19px;color:#4b5563">${i.step === 1 ? "Pas intéressé ? " : ""}<a href="${escapeHtml(i.unsubscribeUrl)}" style="color:#4b5563">Ne plus recevoir de messages</a></p><p style="margin:0;font-size:11px;line-height:16px;color:#6b7280">${foot.map(escapeHtml).join("<br>")}</p></div></body></html>`;
  const text = [...lines.map((l) => (typeof l === "string" ? l : l.link)).flatMap((l) => [l, ""]), ...sig, "", "--", ...foot, `Ne plus recevoir de messages : ${i.unsubscribeUrl}`].join("\n");
  return { subject, html, text, senderName: `${OWN_SIGNER} | LinkProB2B` };
}
