import { escapeHtml } from "@/lib/email/escape";
import { prettyCity, prettyName, sentenceCase } from "@/lib/outreach/names";
import { activitySentence, pointText, tidyText } from "@/lib/outreach/pitch";
import { atCity, ofService, type Reason } from "@/lib/outreach/reason";
import {
  button,
  callout,
  cards,
  facts,
  note,
  noteLink,
  paragraph,
  sectorBannerUrl,
  sectorThumbUrl,
  shell,
  C,
} from "@/lib/email/design";

/**
 * E-mail de veille commerciale : une entreprise, ses opportunités du jour
 * présentées en cartes, un bouton principal vers sa sélection personnalisée.
 * Gabarit en tableaux et styles en ligne (Outlook, Gmail, Apple Mail, mobile).
 */

export type EmailOpportunity = {
  id: string;
  title: string;
  sector: string | null;
  location: string | null;
  deadline: string | null;
  summary: string | null;
  source: string | null;
  url: string;
  /** Secteur (slug) : photo de la carte. */
  sectorSlug?: string | null;
};

export type OutreachEmailInput = {
  companyName: string;
  subject: string;
  intro: string;
  opportunities: EmailOpportunity[];
  landingUrl: string;
  signupUrl: string;
  unsubscribeUrl: string;
  pixelUrl?: string;
  siteUrl: string;
  /** Pourquoi ce message : activité et zone qui ont déterminé la sélection. */
  reason: string;
  /** Origine des coordonnées (traçabilité). */
  dataSource: string;
  /** Identification de l'expéditeur (lignes de pied de page). */
  sender: string[];
};

/** Remplace {variable} dans un modèle (texte brut, échappé ensuite). */
export function fillTemplate(
  template: string,
  vars: Record<string, string>,
): string {
  return template
    .replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? vars[k] : m))
    .replace(/\s+([,.])/g, "$1")
    .trim();
}

/** Famille de secteur la plus représentée (photo d'en-tête). */
function mainSector(items: EmailOpportunity[]): string | null {
  const count = new Map<string, number>();
  for (const o of items)
    if (o.sectorSlug)
      count.set(o.sectorSlug, (count.get(o.sectorSlug) ?? 0) + 1);
  return [...count.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
}

const footerNotes = (
  i: {
    reason: string;
    dataSource: string;
    sender: string[];
    unsubscribeUrl: string;
  },
  unsubscribe: string,
  extra = "",
) =>
  note(escapeHtml(i.reason)) +
  note(`${extra}${escapeHtml(i.dataSource)}`) +
  note(i.sender.map(escapeHtml).join("<br>")) +
  note(noteLink(unsubscribe, i.unsubscribeUrl));

export function renderOutreachEmail(i: OutreachEmailInput): {
  subject: string;
  html: string;
  text: string;
} {
  const n = i.opportunities.length;
  const html = shell({
    base: i.siteUrl,
    subject: i.subject,
    preheader: `${n} opportunité${n > 1 ? "s" : ""} sélectionnée${n > 1 ? "s" : ""} pour ${i.companyName}`,
    kicker: "Sélection du jour",
    title: `${n} opportunité${n > 1 ? "s" : ""} correspondant à votre activité`,
    heroImage: sectorBannerUrl(i.siteUrl, mainSector(i.opportunities)),
    body:
      paragraph(`Bonjour ${i.companyName},`) +
      paragraph(i.intro) +
      button("Découvrir les opportunités", i.landingUrl) +
      cards(
        i.opportunities.map((o) => ({
          kicker: o.sector,
          title: o.title,
          url: o.url,
          summary: o.summary,
          meta: [o.location, o.source ? `Source : ${o.source}` : null].filter(
            (x): x is string => Boolean(x),
          ),
          deadline: o.deadline,
          image: sectorThumbUrl(i.siteUrl, o.sectorSlug),
        })),
      ) +
      callout({
        kicker: "Gratuit",
        title: "Recevez automatiquement les prochaines opportunités",
        text: "LinkProB2B rassemble chaque jour les appels d'offres et besoins d'entreprises partout en France. Créez un compte gratuit pour recevoir les opportunités adaptées à votre activité.",
        cta: { label: "Créer mon compte gratuitement", url: i.signupUrl },
      }),
    notes: footerNotes(
      i,
      "Ne plus recevoir ces sélections",
      "Les opportunités proviennent de sources publiques (BOAMP, TED…) ou d'entreprises inscrites sur LinkProB2B ; l'annonce officielle fait foi. ",
    ),
    pixelUrl: i.pixelUrl,
  });
  const text = [
    `${n} opportunité${n > 1 ? "s" : ""} correspondant à votre activité`,
    "",
    `Bonjour ${i.companyName},`,
    "",
    i.intro,
    "",
    `Découvrir les opportunités : ${i.landingUrl}`,
    "",
    ...i.opportunities.flatMap((o) => [
      `• ${o.title}`,
      [
        o.sector,
        o.location,
        o.deadline ? `date limite : ${o.deadline}` : null,
        o.source ? `source : ${o.source}` : null,
      ]
        .filter(Boolean)
        .join(" · "),
      `  Voir l'opportunité : ${o.url}`,
      "",
    ]),
    `Recevez automatiquement les prochaines opportunités : ${i.signupUrl}`,
    "",
    i.reason,
    i.dataSource,
    ...i.sender,
    `Ne plus recevoir ces sélections : ${i.unsubscribeUrl}`,
  ].join("\n");
  return { subject: i.subject, html, text };
}

export type NeedEmailInput = {
  companyName: string;
  subject: string;
  /** Activité de l'entreprise contactée (code NAF, secteur), telle qu'elle figure dans sa fiche publique */
  activity: string;
  need: EmailOpportunity & { budget: string | null; buyer: string | null };
  messageUrl: string;
  unsubscribeUrl: string;
  pixelUrl?: string;
  siteUrl: string;
  reason: string;
  dataSource: string;
  sender: string[];
};

/**
 * E-mail dédié à UN besoin publié par une entreprise inscrite : court, factuel, sans relation
 * préalable supposée, avec une action principale « Envoyer un message ».
 */
export function renderNeedEmail(i: NeedEmailInput): {
  subject: string;
  html: string;
  text: string;
} {
  const n = i.need;
  const pairs = [
    n.sector ? ["Secteur", n.sector] : null,
    n.location ? ["Lieu", n.location] : null,
    n.budget ? ["Budget indiqué", n.budget] : null,
    n.deadline ? ["Réponse souhaitée avant le", n.deadline] : null,
  ].filter((x): x is [string, string] => Boolean(x));
  const intro = `Une entreprise a publié sur LinkProB2B un besoin qui pourrait correspondre à l'activité de ${i.companyName}.`;
  const why = `Au regard de votre activité (${i.activity})${n.location ? ` et de votre localisation` : ""}, nous pensons que cette demande peut vous intéresser. Vous pouvez consulter le détail et écrire directement à l'entreprise qui l'a publiée, sans créer de compte.`;
  const needCard = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:4px 0 18px;border:1px solid ${C.border};border-left:4px solid ${C.teal};border-radius:12px;background:${C.soft}"><tr><td style="padding:18px 20px">
<p style="margin:0 0 6px;font-size:18px;line-height:24px;font-weight:800;color:${C.navy}">${escapeHtml(n.title)}</p>
${n.buyer ? `<p style="margin:0 0 8px;font-size:13px;line-height:19px;color:${C.muted}">Publié par <strong style="color:${C.slate}">${escapeHtml(n.buyer)}</strong></p>` : ""}
${n.summary ? `<p style="margin:0;font-size:14px;line-height:22px;color:${C.slate}">${escapeHtml(n.summary)}</p>` : ""}
${facts(pairs)}
</td></tr></table>`;
  const html = shell({
    base: i.siteUrl,
    subject: i.subject,
    preheader: n.title,
    kicker: "Besoin publié par une entreprise",
    title: "Une entreprise recherche un prestataire",
    heroImage: sectorBannerUrl(i.siteUrl, n.sectorSlug),
    body:
      paragraph("Bonjour,") +
      paragraph(intro) +
      needCard +
      paragraph(why) +
      button("ENVOYER UN MESSAGE", i.messageUrl) +
      `<p style="margin:0 0 18px;clear:both;font-size:13px;line-height:19px;color:${C.muted}">Sans création de compte : votre message est transmis directement à l'entreprise. <a href="${escapeHtml(n.url)}" style="color:${C.tealDark};font-weight:600">Voir le besoin</a></p>`,
    notes: footerNotes(i, "Ne plus recevoir de messages de LinkProB2B"),
    pixelUrl: i.pixelUrl,
  });
  const text = [
    "Bonjour,",
    "",
    intro,
    "",
    `• ${n.title}`,
    ...(n.buyer ? [`  Publié par ${n.buyer}`] : []),
    ...(n.summary ? [`  ${n.summary}`] : []),
    ...pairs.map(([k, v]) => `  ${k} : ${v}`),
    "",
    why,
    "",
    `ENVOYER UN MESSAGE : ${i.messageUrl}`,
    `Voir le besoin : ${n.url}`,
    "",
    "LinkProB2B ne vous demandera jamais de mot de passe, de coordonnées bancaires ni de paiement par e-mail.",
    "",
    "L'équipe LinkProB2B",
    "",
    i.reason,
    i.dataSource,
    ...i.sender,
    `Ne plus recevoir de messages de LinkProB2B : ${i.unsubscribeUrl}`,
  ].join("\n");
  return { subject: i.subject, html, text };
}

export type CompanyPresentationInput = {
  companyName: string;
  /** Activité et ville du destinataire (première phrase personnalisée). */
  recipient?: {
    activity: string | null;
    city: string | null;
    icebreaker?: string | null;
    publicAwards?: number | null;
  };
  /** Raison concrète d'écrire à cette entreprise (outreach/reason.ts) ; absente : rédaction générale. */
  reason?: Reason | null;
  /** « , de façon ponctuelle ou régulière » quand le client dit faire les deux. */
  rhythm?: string;
  /** Étape de la séquence : 1 = premier contact, 2 = relance (J+3), 3 = dernier message (J+7) */
  step?: 1 | 2 | 3 | 4;
  subject: string;
  presented: {
    name: string;
    tagline: string | null;
    city: string | null;
    activities: string[];
    description: string | null;
    url: string;
    sectorSlug: string | null;
    headline?: string | null;
    points?: string[];
    person?: string | null;
    proof?: string | null;
    /** Ce que le client offre gratuitement (devis, visite…) : l'appel à l'action du premier e-mail. */
    freebie?: string | null;
  };
  /** Lien suivi vers le formulaire de message de l'entreprise présentée. */
  messageUrl?: string;
  /** Une réponse à cet e-mail parvient à l'entreprise présentée (adresse en réponse). */
  replyReaches?: boolean;
  /** Adresse lisible de la fiche (affichée en clair sous le bouton, pour rassurer avant de cliquer). */
  displayUrl?: string;
  unsubscribeUrl: string;
  pixelUrl?: string;
  siteUrl: string;
  /** Pied de page : pourquoi cette entreprise reçoit ce message. */
  notice: string;
  dataSource: string;
  sender: string[];
};

/**
 * Offre « Visibilité » : présentation d'UNE entreprise inscrite sur LinkProB2B (demande validée par
 * l'équipe) à une entreprise ciblée. Court, factuel, une seule action : « Découvrir l'entreprise ».
 */

export function renderCompanyPresentationEmail(i: CompanyPresentationInput): {
  subject: string;
  html: string;
  text: string;
} {
  // Méthode lemlist : e-mail court, écrit comme un message personnel (pas de logo, d'image ni de bouton,
  // aucun pixel de suivi), première phrase sur le destinataire, un seul appel à l'action, séquence en
  // 3 temps (premier contact, relance à J+3, dernier message à J+7) arrêtée dès que la personne agit.
  // Rien n'est inventé : seules la fiche de l'entreprise et l'annonce validée par l'équipe sont utilisées.
  // Noms et textes remis en forme (capitales du registre, forme juridique, texte tout en majuscules)
  const p = {
    ...i.presented,
    name: prettyName(i.presented.name),
    city: i.presented.city ? prettyCity(i.presented.city) : i.presented.city,
    headline: i.presented.headline ? sentenceCase(i.presented.headline) : i.presented.headline,
    tagline: i.presented.tagline ? sentenceCase(i.presented.tagline) : i.presented.tagline,
    description: i.presented.description ? sentenceCase(i.presented.description) : i.presented.description,
    points: (i.presented.points ?? []).map(sentenceCase),
    proof: i.presented.proof ? sentenceCase(i.presented.proof) : i.presented.proof,
    freebie: i.presented.freebie ? sentenceCase(i.presented.freebie) : i.presented.freebie,
    person: i.presented.person ? prettyName(i.presented.person) : i.presented.person,
  };
  const step = i.step ?? 1;
  const what = (p.activities[0] ?? "").toLowerCase();
  const place = prettyCity(i.recipient?.city);
  const where = atCity(place);
  const why = i.reason ?? null;
  const points = (p.points ?? []).slice(0, 3);
  // Signé par une personne quand le client a donné son nom (méthode lemlist) ; l'envoi par LinkProB2B est indiqué en pied de page
  const sig = [
    `Bonne journée,`,
    ...(p.person ? [p.person] : []),
    `${p.name}${p.city ? `, ${p.city}` : ""}`,
  ];
  const via = `Message envoyé par LinkProB2B pour le compte de ${p.name}.`;
  // « l'entreprise Carrondo » (et non « Entreprise CARRONDO »), sans répéter « Entreprise » s'il est dans le nom
  const them = `l'entreprise ${prettyName(i.companyName.replace(/^entreprise\s+/i, ""))}`;
  const me = p.person
    ? `Je m'appelle ${p.person}, je travaille chez ${p.name}${p.city ? ` à ${p.city}` : ""}.`
    : `Je vous écris de la part de ${p.name}${p.city ? `, à ${p.city}` : ""}.`;
  const offer = [
    activitySentence({ names: [i.presented.name, p.name], headline: p.headline, tagline: p.tagline, description: p.description, activity: what || null }),
    points.length ? `En quelques mots : ${points.map(pointText).join(", ")}.` : null,
  ]
    .filter(Boolean)
    .join(" ");
  let lines: (string | { link: string })[];
  if (step === 1) {
    // Premier e-mail SANS lien (meilleure délivrabilité) : on demande une réponse, le lien vient ensuite
    // Accroche (méthode lemlist) : un fait réel sur le destinataire, lu sur son site ou dans les données publiques
    const awards = i.recipient?.publicAwards ?? 0;
    const hook = i.recipient?.icebreaker
      ? `J'ai vu sur votre site que ${i.recipient.icebreaker}.`
      : awards > 0
        ? `J'ai vu que ${them} a déjà remporté ${awards > 1 ? "plusieurs marchés publics" : "un marché public"}.`
        : null;
    // Offre concrète : ce que le client propose gratuitement (« un devis gratuit », une visite…)
    const free = p.freebie ? `Je peux vous proposer ${pointText(p.freebie)}${/gratuit|offert/i.test(p.freebie) ? "" : ", gratuitement"} et sans engagement.` : null;
    lines = why ? [
      "Bonjour,",
      ...(hook ? [hook] : []),
      `${me} Je vous écris parce que ${why.because}.`,
      `Nous proposons ${why.service}${i.rhythm ?? ""}.${place && p.city && place.toLowerCase() !== p.city.toLowerCase() ? " Nous nous déplaçons jusque chez vous." : ""}`,
      ...(p.proof ? [`Une de nos dernières réalisations : ${pointText(p.proof)}.`] : []),
      why.question,
      free ? `${free} Répondez-moi simplement, même en un mot.` : "Si vous voulez en parler, répondez-moi simplement, même en un mot.",
    ] : [
      "Bonjour,",
      ...(hook
        ? [hook, `${me} Je pense que nous pourrions vous être utiles.`]
        : [
            `${me} Je me permets de vous contacter car ${them}${where} fait partie des sociétés avec lesquelles nous aimerions travailler.`,
          ]),
      ...(offer ? [offer] : []),
      ...(!offer && p.description ? [tidyText(p.description)] : []),
      ...(p.proof
        ? [`Une de nos dernières réalisations : ${pointText(p.proof)}.`]
        : []),
      free
        ? `${free} Ça vous intéresse ? Si oui, répondez-moi simplement, même en un mot.`
        : `Je vous propose un premier échange de 10 minutes par téléphone, sans engagement, pour voir si nous pouvons vous être utiles. Ça vous intéresse ? Si oui, répondez-moi simplement, même en un mot.`,
    ];
  } else if (step === 2) {
    lines = [
      "Bonjour,",
      why
        ? `Je reviens vers vous au sujet ${ofService(why.service)}, au cas où mon message serait passé inaperçu.`
        : `Je reviens vers vous, au cas où mon précédent message serait passé inaperçu.`,
      `Si vous voulez voir ce que fait ${p.name} avant d'en parler, tout est sur notre page. Vous pouvez y demander à être recontacté en un clic, sans créer de compte :`,
      { link: p.url },
      `Et bien sûr, vous pouvez aussi me répondre directement.`,
    ];
  } else if (step === 3) {
    lines = [
      "Bonjour,",
      `Je ne veux pas encombrer votre boîte, c'est donc mon dernier message.`,
      `Si un besoin se présente plus tard, vous pourrez toujours nous retrouver ici :`,
      { link: p.url },
    ];
  } else {
    // Réponse à une entreprise qui a répondu : on lui donne le moyen d'être mise en relation
    lines = [
      "Bonjour,",
      `Merci pour votre réponse !`,
      `Voici notre page, avec nos prestations. Un clic sur « Je souhaite être mis en relation » et ${p.person ? "je reçois" : "nous recevons"} vos coordonnées pour vous recontacter rapidement :`,
      { link: p.url },
      `Vous pouvez aussi tout simplement continuer à me répondre ici.`,
    ];
  }
  // Objet « Client pour Destinataire » : les deux noms remis en forme (y compris les objets déjà en file)
  const cleanSubject = i.subject.includes(" pour ")
    ? i.subject.split(" pour ").map((part, k, all) => (k === 0 || k === all.length - 1 ? prettyName(part) : part)).join(" pour ")
    : i.subject;
  const subject = step === 1 ? cleanSubject : `Re: ${cleanSubject}`;
  const P = (t: string) =>
    `<p style="margin:0 0 14px">${escapeHtml(t).replace(/« /g, "«&nbsp;").replace(/ »/g, "&nbsp;»").replace(/\n/g, "<br>")}</p>`;
  const body =
    lines
      .map((l) =>
        typeof l === "string"
          ? P(l)
          : `<p style="margin:0 0 14px"><a href="${escapeHtml(l.link)}" style="color:#1a56db">${escapeHtml(i.displayUrl ?? l.link.replace(/^https?:\/\//, "").split("?")[0])}</a></p>`,
      )
      .join("") +
    `<p style="margin:0 0 14px">${sig.map(escapeHtml).join("<br>")}</p>`;
  const foot = [via, i.notice, i.dataSource, ...i.sender]
    .map(escapeHtml)
    .join("<br>");
  const html = `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(subject)}</title></head><body style="margin:0;padding:16px;background:#ffffff"><div style="max-width:560px;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:22px;color:#1f2937">${body}<p style="margin:28px 0 8px;font-size:13px;line-height:19px;color:#4b5563">${step < 4 ? "Pas intéressé ? " : ""}<a href="${escapeHtml(i.unsubscribeUrl)}" style="color:#4b5563">Ne plus recevoir de messages</a></p><p style="margin:0;font-size:11px;line-height:16px;color:#6b7280">${foot}</p></div></body></html>`;
  const text = [
    ...lines
      .map((l) => (typeof l === "string" ? l : l.link))
      .flatMap((l) => [l, ""]),
    ...sig,
    "",
    "--",
    via,
    i.notice,
    i.dataSource,
    ...i.sender,
    `Ne plus recevoir de messages : ${i.unsubscribeUrl}`,
  ].join("\n");
  return { subject, html, text };
}
