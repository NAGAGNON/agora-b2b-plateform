import { escapeHtml } from "@/lib/email/escape";
import { C } from "@/lib/email/design";
import { inRegion } from "@/lib/geo";

/**
 * Message aux inscrits qu'on n'a pas revus : une lettre courte, une seule question, une réponse en un mot.
 * Sans image ni encadré : ces personnes ont déjà reçu nos alertes et nos e-mails illustrés sans revenir.
 *  - fiche   : métier et région connus, on demande ce qui a bloqué ;
 *  - ville   : métier deviné d'après les offres regardées, on demande la ville ;
 *  - metier  : rien n'est connu, on demande le métier et la ville.
 */
export type ComebackPerson = {
  firstName: string | null;
  signedUp: Date;
  /** Dernière offre regardée dans ce métier (personne sans fiche) */
  viewedAt?: Date | null;
  sector: string | null;
  region: { name: string; slug: string } | null;
  /** Marchés auxquels on peut répondre dans ce métier et cette région (hors projets à venir) */
  openInRegion: number;
  hasProfile: boolean;
};

export type ComebackEmail = { kind: "fiche" | "ville" | "metier"; subject: string; preheader: string; hello: string; before: string[]; choices: string[]; after: string[]; link: { label: string; path: string }; stop: string };

/** Le métier dans une phrase : « des marchés de nettoyage ». */
const TRADES: Record<string, string> = {
  "assurances-finance": "d'assurance",
  "batiment-technique": "du bâtiment",
  "communication-evenementiel": "de communication",
  conseil: "de conseil",
  cybersecurite: "de cybersécurité",
  "dechets-environnement": "de gestion des déchets",
  "electricite-automatisme": "d'électricité",
  energie: "de l'énergie",
  "espaces-verts": "d'espaces verts",
  formation: "de formation",
  "fournitures-industrielles": "de fournitures",
  informatique: "informatiques",
  "ingenierie-etudes": "d'ingénierie",
  "maintenance-industrielle": "de maintenance",
  "nettoyage-proprete": "de nettoyage",
  "restauration-alimentation": "de restauration",
  "securite-surete": "de sécurité",
  "services-aux-entreprises": "de services aux entreprises",
  "sous-traitance-industrielle": "de sous-traitance industrielle",
  telecoms: "de télécoms",
  "transport-logistique": "de transport",
  "travaux-btp": "de travaux",
};

const MIN_OPEN = 3;
const month = (d: Date) => new Intl.DateTimeFormat("fr-FR", { month: "long", timeZone: "Europe/Paris" }).format(d);
const inMonth = (d: Date) => `en ${month(d)}`;

export function comebackEmail(p: ComebackPerson): ComebackEmail {
  const hello = p.firstName ? `Bonjour ${p.firstName},` : "Bonjour,";
  const trade = p.sector ? TRADES[p.sector] : undefined;
  const stop = "Si LinkProB2B ne vous intéresse plus, répondez « non » et nous arrêtons de vous écrire.";
  if (p.hasProfile && trade && p.sector) {
    const local = p.region && p.openInRegion >= MIN_OPEN ? p.region : null;
    return {
      kind: "fiche",
      subject: "Qu'est-ce qui vous a manqué ?",
      preheader: "Un chiffre suffit pour me répondre.",
      hello,
      before: [`Vous avez créé votre compte LinkProB2B ${inMonth(p.signedUp)}, et depuis, plus de nouvelles. J'aimerais comprendre ce qui vous a manqué.`, "Répondez simplement avec un chiffre :"],
      choices: ["Je n'ai pas eu le temps", "Les marchés proposés ne me correspondent pas", "Répondre à un marché me paraît trop compliqué", "Cela ne m'intéresse plus"],
      after: [
        "Je lis toutes les réponses. Si c'est 2 ou 3, on cherche une solution avec vous.",
        ...(local ? [`Pour information, ${p.openInRegion.toLocaleString("fr-FR")} marchés ${trade} sont ouverts en ce moment ${inRegion(local.name)}.`] : []),
      ],
      link: { label: local ? "Voir ces marchés" : `Voir les marchés ${trade}`, path: `/opportunites/${local ? `${local.slug}/` : ""}${p.sector}` },
      stop: "",
    };
  }
  if (trade && p.sector)
    return {
      kind: "ville",
      subject: "Dans quelle ville travaillez-vous ?",
      preheader: "Il me manque juste cette information.",
      hello,
      before: [
        `${inMonth(p.viewedAt ?? p.signedUp).replace(/^e/, "E")}, vous avez regardé des marchés ${trade} sur LinkProB2B. Il nous manque une seule information pour vous être utile : votre ville.`,
        "Répondez à cet e-mail avec son nom, par exemple « Lyon ». Nous réglons votre compte, et vous recevrez les marchés proches de chez vous.",
      ],
      choices: [],
      after: ["Vous préférez le faire vous-même ? Cela prend une minute."],
      link: { label: "Choisir ma ville", path: `/dashboard/alertes?secteur=${p.sector}` },
      stop,
    };
  return {
    kind: "metier",
    subject: "Quel est votre métier ?",
    preheader: "Deux mots suffisent pour me répondre.",
    hello,
    before: [
      `Vous avez créé votre compte LinkProB2B ${inMonth(p.signedUp)}, mais il nous manque deux informations pour vous être utile : votre métier et votre ville.`,
      "Répondez simplement à cet e-mail, par exemple « peinture, Rennes ». Nous réglons votre compte, et vous recevrez les marchés publics qui vous correspondent.",
    ],
    choices: [],
    after: ["Vous préférez le faire vous-même ? Cela prend une minute."],
    link: { label: "Indiquer mon métier", path: "/dashboard/alertes" },
    stop,
  };
}

const P = (html: string, size = 16) => `<p style="margin:0 0 16px;font-size:${size}px;line-height:${size + 10}px;color:${C.slate}">${html}</p>`;

export function renderComeback(e: ComebackEmail, base: string, unsubscribeUrl: string): { html: string; text: string } {
  const url = base + e.link.path;
  const list = e.choices.length
    ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 0 18px">${e.choices.map((c, i) => `<tr><td valign="top" style="padding:3px 12px 3px 0;font-size:16px;line-height:26px;font-weight:700;color:${C.tealDark}">${i + 1}</td><td valign="top" style="padding:3px 0;font-size:16px;line-height:26px;color:${C.slate}">${escapeHtml(c)}</td></tr>`).join("")}</table>`
    : "";
  const html = `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light only"><title>${escapeHtml(e.subject)}</title></head>
<body style="margin:0;padding:0;background:#ffffff;font-family:Inter,Segoe UI,Helvetica,Arial,sans-serif;-webkit-text-size-adjust:100%">
<div style="display:none;max-height:0;overflow:hidden;opacity:0">${escapeHtml(e.preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:28px 20px"><table role="presentation" width="560" cellpadding="0" cellspacing="0" style="width:100%;max-width:560px"><tr><td>
${P(escapeHtml(e.hello))}
${e.before.map((t) => P(escapeHtml(t))).join("\n")}
${list}
${e.after.map((t) => P(escapeHtml(t))).join("\n")}
<p style="margin:0 0 22px;font-size:16px;line-height:26px"><a href="${escapeHtml(url)}" style="color:${C.tealDark};font-weight:700;text-decoration:underline">${escapeHtml(e.link.label)}</a></p>
${e.stop ? P(escapeHtml(e.stop)) : ""}
${P("Bonne journée,")}
<table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 0 26px"><tr><td valign="middle" style="padding-right:12px"><img src="${escapeHtml(base)}/email/logo-mark.png" width="38" height="28" alt="LinkProB2B" style="display:block;border:0;width:38px;height:28px"></td>
<td valign="middle" style="font-size:16px;line-height:22px;color:${C.navy}"><strong>Guy-Roland</strong><br><span style="font-size:14px;color:${C.muted}">LinkProB2B</span></td></tr></table>
<p style="margin:0;padding:14px 0 0;border-top:1px solid #E2E8F0;font-size:12px;line-height:18px;color:${C.muted}">Vous recevez ce message car vous avez un compte sur <a href="${escapeHtml(base)}" style="color:${C.muted}">linkprob2b.com</a>. <a href="${escapeHtml(unsubscribeUrl)}" style="color:${C.muted}">Ne plus recevoir nos e-mails</a></p>
</td></tr></table></td></tr></table></body></html>`;
  const text = [e.hello, "", ...e.before.flatMap((t) => [t, ""]), ...e.choices.map((c, i) => `${i + 1}. ${c}`), ...(e.choices.length ? [""] : []), ...e.after.flatMap((t) => [t, ""]), `${e.link.label} : ${url}`, "", ...(e.stop ? [e.stop, ""] : []), "Bonne journée,", "Guy-Roland", "LinkProB2B", "", `Ne plus recevoir nos e-mails : ${unsubscribeUrl}`].join("\n");
  return { html, text };
}
