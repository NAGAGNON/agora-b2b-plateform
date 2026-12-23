/** Textes des retours de campagne, partagés par la fenêtre du client, l'encart « à faire » et les e-mails. */
export type ReturnKind = "INTRO" | "MESSAGE" | "REPLY" | "QUESTION";
export type CampaignReturn = {
  id: string;
  kind: ReturnKind;
  who: string;
  activity: string | null;
  city: string | null;
  email: string;
  phone: string | null;
  /** Ce que l'entreprise a écrit ; vide pour une demande de mise en relation en un clic. */
  quote: string | null;
  at: string;
};

export function returnTitle(r: Pick<CampaignReturn, "kind" | "who" | "phone">): string {
  if (r.kind === "QUESTION") return `${r.who} vous a posé une question`;
  if (r.kind === "INTRO") return `${r.who} demande une mise en relation avec vous`;
  if (r.kind === "MESSAGE") return `${r.who} vous a écrit`;
  return r.phone ? `${r.who} attend votre appel` : `${r.who} souhaite échanger avec vous`;
}

const REASON: Record<ReturnKind, string> = {
  REPLY: "Vous avez répondu à notre message, je vous appelle pour en parler.",
  QUESTION: "Vous nous avez posé une question, je vous appelle pour y répondre.",
  INTRO: "Vous avez demandé à être mis en relation avec nous.",
  MESSAGE: "Vous nous avez écrit, je vous appelle pour en parler.",
};
/** Phrase d'ouverture au téléphone : courte, prête à lire. */
export const callScript = (kind: ReturnKind, company: string) => `Bonjour, ${company}. ${REASON[kind]} Avez-vous quelques minutes ?`;

const THANKS: Record<ReturnKind, string> = {
  REPLY: "Merci pour votre réponse.",
  QUESTION: "Merci pour votre question.",
  INTRO: "Merci pour votre demande de mise en relation.",
  MESSAGE: "Merci pour votre message.",
};
/** E-mail prêt à envoyer depuis la messagerie du client (il le complète avant l'envoi). */
export function replyMailto(r: Pick<CampaignReturn, "kind" | "email">, company: string, person?: string | null): string {
  const body = `Bonjour,\n\n${THANKS[r.kind]}\n\nQuel jour puis-je vous appeler 10 minutes pour parler de votre besoin ?\n\nBonne journée,\n${[person?.trim(), company].filter(Boolean).join("\n")}`;
  return `mailto:${r.email}?subject=${encodeURIComponent(`${company} : suite à votre message`)}&body=${encodeURIComponent(body)}`;
}

/** Premier numéro français d'un texte (signature comprise), en groupes de deux chiffres. */
export function phoneIn(text: string): string | null {
  const m = /(?<![\d+])(?:\+33 ?(?:\(0\) ?)?|0)[1-9](?:[ .-]?\d{2}){4}(?![ .-]?\d)/.exec(text);
  return m ? m[0].replace(/^\+33 ?(?:\(0\) ?)?/, "0").replace(/\D/g, "").replace(/(\d{2})(?=\d)/g, "$1 ") : null;
}
export const telHref = (phone: string) => `tel:${phone.replace(/[^\d+]/g, "")}`;

/** Métier lisible : « Qualification RGE : Isolation ; Fenêtres ; … » devient « Isolation, fenêtres » (deux au plus, 90 caractères). */
export function shortActivity(raw: string | null): string | null {
  const parts = (raw ?? "")
    .replace(/^\s*qualification rge\s*:\s*/i, "")
    .split(/\s*;\s*/)
    .map((p) => p.replace(/\s+/g, " ").trim())
    .filter(Boolean);
  if (!parts.length) return null;
  const two = parts.length > 1 ? `${parts[0]}, ${parts[1].charAt(0).toLowerCase()}${parts[1].slice(1)}` : parts[0];
  return two.length <= 90 ? two : parts[0].length <= 90 ? parts[0] : `${parts[0].slice(0, 89).replace(/\s+\S*$/, "")}…`;
}
