import { escapeHtml } from "@/lib/email/escape";
import { C, button, note, paragraph, shell } from "@/lib/email/design";

/** E-mail de vœux : une belle image, un mot sincère, un encadré (`gift` : le cadeau à Noël, les marchés ouverts au nouvel an), un seul bouton. */
export type GreetingEmail = {
  occasion: "noel" | "nouvel-an";
  subject: string;
  preheader: string;
  title: string;
  words: string[];
  gift: { kicker: string; title: string; text: string; detail: string };
  cta: { label: string; path: string };
  closing: string;
};

export type GreetingPerson = { firstName: string | null; company: string | null; hasCampaign: boolean };

const IMAGE_ALT = { noel: "Joyeux Noël", "nouvel-an": "Bonne année 2027" };
export const greetingImage = (base: string, occasion: GreetingEmail["occasion"]) => `${base}/email/voeux-${occasion}.jpg?v=1`;

/** Noël : la prochaine campagne à moitié prix. Sans campagne : une première est offerte jusqu'au 14 janvier en plus. */
export function christmasGreeting(p: GreetingPerson): GreetingEmail {
  const name = p.firstName ? `, ${p.firstName}` : "";
  const company = p.company ?? "votre entreprise";
  const gift = p.hasCampaign
    ? {
        title: "Votre prochaine campagne à moitié prix",
        text: `Chaque jour de la semaine, du lundi au vendredi, nous présentons ${company} à de nouvelles entreprises. Votre campagne actuelle vous est offerte jusqu'au 14 janvier. Si vous voulez continuer ensuite, la suivante est à moitié prix.`,
        detail: "Un clic suffit pour garder votre réduction, jusqu'au 14 janvier 2027.",
      }
    : {
        title: "Une campagne offerte, et la suivante à moitié\u00a0prix",
        text: `Chaque jour de la semaine, du lundi au vendredi, nous écrivons à des entreprises proches de chez vous pour leur présenter ${company}. C'est offert jusqu'au 14 janvier. Si vous voulez continuer ensuite, la suivante est à moitié prix.`,
        detail: "Sans carte bancaire et sans engagement. À ouvrir jusqu'au 14 janvier 2027.",
      };
  return {
    occasion: "noel",
    subject: `Joyeux Noël${name}, un cadeau vous attend`,
    preheader: "Merci de faire partie des premières entreprises de LinkProB2B.",
    title: `Joyeux Noël${name}`,
    words: [
      `LinkProB2B est une jeune plateforme, et elle avance grâce à des entreprises comme ${p.company ?? "la vôtre"}. Alors avant tout, merci.`,
      "Je vous souhaite un très beau Noël, du repos et de bons moments avec ceux que vous aimez.",
    ],
    gift: { kicker: "Notre cadeau de Noël", ...gift },
    cta: { label: "J'ouvre mon cadeau", path: "/cadeau" },
    closing: "Belles fêtes à vous et à vos équipes.",
  };
}

/** Marchés publics ouverts au moment de l'envoi : dans le métier de l'entreprise, sinon dans toute la France. */
export type OpenMarkets = { count: number; trade: { slug: string; label: string } | null };

/** Nouvel an : des vœux et les marchés ouverts, sans cadeau. */
export function newYearGreeting(p: GreetingPerson, markets: OpenMarkets): GreetingEmail {
  const name = p.firstName ? `, ${p.firstName}` : "";
  const n = markets.count.toLocaleString("fr-FR").replace(/\s/g, "\u00a0");
  const title = markets.trade ? `${n} marchés publics ouverts dans votre\u00a0métier` : `${n} marchés publics ouverts en France`;
  return {
    occasion: "nouvel-an",
    subject: `Bonne année 2027${name}`,
    preheader: `${title} en ce début d'année.`,
    title: `Bonne année 2027${name}`,
    words: [
      `Je vous souhaite une année en bonne santé, de beaux projets et de nouveaux clients pour ${p.company ?? "votre entreprise"}.`,
      "Merci d'avoir rejoint LinkProB2B. En 2027, notre objectif ne change pas : vous aider à trouver des clients et à gagner des marchés.",
    ],
    gift: {
      kicker: "Pour bien commencer l'année",
      title,
      text: `${markets.trade ? `${markets.trade.label}, partout en France. ` : ""}Choisissez celui qui vous intéresse : nous vous guidons, question par question, jusqu'au dépôt de votre dossier.`,
      detail: "Nombre de marchés ouverts au 1er\u00a0janvier 2027.",
    },
    cta: { label: "Voir les marchés ouverts", path: `/opportunites?type=PUBLIC_TENDER${markets.trade ? `&secteur=${markets.trade.slug}` : ""}` },
    closing: "Au plaisir de vous accompagner en 2027.",
  };
}

const solid = (c: string) => `background-color:${c};background-image:linear-gradient(${c},${c})`;

function giftCard(g: GreetingEmail["gift"]): string {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:8px 0 22px;border-radius:16px;${solid("#0B5D4E")}"><tr><td style="padding:24px 24px 22px">
<p style="margin:0 0 8px;font-size:12px;line-height:16px;font-weight:700;letter-spacing:.7px;text-transform:uppercase;color:#99F6E4">${escapeHtml(g.kicker)}</p>
<p style="margin:0 0 10px;font-size:22px;line-height:28px;font-weight:800;color:#ffffff">${escapeHtml(g.title)}</p>
<p style="margin:0 0 14px;font-size:15px;line-height:24px;color:#E6FFFA">${escapeHtml(g.text)}</p>
<p style="margin:0;padding:12px 0 0;border-top:1px solid #2B7D6E;font-size:13px;line-height:19px;font-weight:600;color:#CCFBF1">${escapeHtml(g.detail)}</p>
</td></tr></table>`;
}

export function renderGreeting(e: GreetingEmail, base: string): { html: string; text: string } {
  const url = base + e.cta.path;
  const sign = `<p style="margin:0 0 4px;font-size:15px;line-height:24px;color:${C.slate}">${escapeHtml(e.closing)}</p>
<p style="margin:0 0 20px;font-size:15px;line-height:22px;color:${C.navy}"><strong>Guy-Roland Yeo</strong><br><span style="color:${C.muted};font-size:13px">Fondateur de LinkProB2B</span></p>`;
  const html = shell({
    base,
    subject: e.subject,
    preheader: e.preheader,
    title: e.title,
    heroImage: greetingImage(base, e.occasion),
    heroAlt: IMAGE_ALT[e.occasion],
    body: `${e.words.map(paragraph).join("")}${giftCard(e.gift)}${button(e.cta.label, url, { align: "center" })}${sign}`,
    signature: false,
    notes: note(escapeHtml("Vous recevez ce message car vous avez un compte LinkProB2B. Pour ne plus recevoir nos e‑mails : Mon espace, rubrique Paramètres.")),
  });
  const text = [e.title, "", ...e.words.flatMap((w) => [w, ""]), `${e.gift.kicker} : ${e.gift.title}`, e.gift.text, e.gift.detail, "", `${e.cta.label} : ${url}`, "", e.closing, "Guy-Roland Yeo, fondateur de LinkProB2B"].join("\n");
  return { html, text };
}
