import { escapeHtml } from "@/lib/email/escape";
import { C, button, note, paragraph, shell } from "@/lib/email/design";

/** E-mail de vœux (Noël, nouvel an) : une belle image, un mot sincère, un cadeau, un seul bouton. */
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
        text: `Chaque jour de la semaine, du lundi au vendredi, nous présentons ${company} à de nouvelles entreprises. Votre campagne actuelle vous est offerte jusqu'au 14 janvier. Pour continuer ensuite, la suivante est à moins 50 %.`,
        detail: "Un clic suffit pour garder votre réduction, jusqu'au 14 janvier 2027.",
      }
    : {
        title: "Une campagne offerte, et la suivante à moitié prix",
        text: `Chaque jour de la semaine, du lundi au vendredi, nous écrivons à des entreprises proches de chez vous pour leur présenter ${company}. C'est offert jusqu'au 14 janvier. Si vous voulez continuer ensuite, votre prochaine campagne est à moins 50 %.`,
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

/** Nouvel an : un premier mémoire technique préparé avec la personne, offert. */
export function newYearGreeting(p: GreetingPerson): GreetingEmail {
  const name = p.firstName ? `, ${p.firstName}` : "";
  return {
    occasion: "nouvel-an",
    subject: `Bonne année 2027${name}, commençons par un cadeau`,
    preheader: "Votre prochain mémoire technique est offert.",
    title: `Bonne année 2027${name}`,
    words: [
      `Je vous souhaite une année en bonne santé, de beaux projets et de nouveaux clients pour ${p.company ?? "votre entreprise"}.`,
      "Et parce qu'une bonne année commence souvent par un premier marché, nous voulons vous aider à le préparer.",
    ],
    gift: {
      kicker: "Notre cadeau de nouvelle année",
      title: "Votre prochain mémoire technique, offert",
      text: "C'est le document le plus long à écrire, et souvent celui qui fait la différence. Choisissez un marché, répondez à quelques questions sur votre équipe et votre méthode, et nous préparons une première version avec vous. Vous la relisez, vous la complétez, vous la déposez.",
      detail: "À utiliser avant le 31 mars 2027.",
    },
    cta: { label: "Je choisis mon marché", path: "/dashboard/recommandations" },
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
