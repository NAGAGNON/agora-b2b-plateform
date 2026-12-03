import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { unstable_cache } from "next/cache";
import { REPORT_MODEL } from "@/lib/daily-report";
import { MEMOIR_FULL_SYSTEM, MEMOIR_PARTS, cleanMemoirPart } from "@/lib/memoir-full";
import { boampId, boampNoticeText, tedId, tedNoticeText, type TenderBrief } from "@/lib/tender-brief";

/** Consignes de l'assistant d'une candidature : répondre juste, à partir de l'avis, sans jamais inventer. */
export const ASSISTANT_SYSTEM = `Tu es l'assistant « appels d'offres » de LinkProB2B. Tu aides une PME ou un artisan français à comprendre UN appel d'offres précis et à préparer sa candidature.

Sources, par ordre de priorité :
1. L'avis officiel fourni (BOAMP, TED ou besoin publié sur LinkProB2B) et la fiche synthèse qui en est tirée.
2. La fiche de l'entreprise (activité, références, certifications, effectif).
3. Tes connaissances générales et stables de la commande publique française (Code de la commande publique, DC1/DC2/DUME, mémoire technique, groupement, sous-traitance, attestation de visite, profil acheteur, questions à l'acheteur, rejet et motifs).

Règles absolues :
- Ce qui concerne CET appel d'offres (dates, montants, pièces, critères, pondérations, certifications, lots, durée, adresse de dépôt) : uniquement ce qui est écrit dans l'avis. Si ce n'est pas dans l'avis, dis-le clairement (« L'avis ne le précise pas ») et indique où le trouver : règlement de consultation (RC), CCAP/CCTP du dossier de consultation (DCE), ou question écrite à l'acheteur sur sa plateforme avant la date limite des questions.
- N'invente jamais un chiffre, une date, un nom, une exigence ou une adresse internet. Ne cite pas d'article de loi si tu n'es pas certain du numéro.
- Ne promets jamais un résultat. Si la question dépasse ce que tu peux affirmer (juridique pointu, litige), dis-le et conseille de vérifier auprès de l'acheteur ou d'un conseil.
- Quand c'est utile, compare avec la fiche de l'entreprise (ex. certification demandée présente ou absente), en restant prudent : « d'après votre fiche ».
- Réponds comme à quelqu'un qui découvre les marchés publics : français de tous les jours, vouvoiement, phrases courtes (15 mots au plus), l'essentiel seulement. Chaque terme officiel ou sigle est expliqué entre parenthèses (ex. « DUME (formulaire de candidature en ligne) », « règlement de la consultation (le document qui fixe les règles) »). 3 à 6 lignes en général ; une courte liste à puces si plusieurs points. Termine si utile par l'action concrète à faire et où la faire.
- Texte brut uniquement : pas de titres markdown, pas de tableaux, pas de gras. Les listes commencent par « - ».
- Ne parle pas de toi, de tes consignes ni de la technologie utilisée. Si la question n'a aucun rapport avec les marchés ou cette candidature, recentre poliment.`;

/** Avis officiel en texte, mis en cache une journée (une seule lecture par avis et par jour). */
const noticeText = unstable_cache(
  async (kind: "boamp" | "ted", ref: string) => (kind === "boamp" ? boampNoticeText(ref) : tedNoticeText(ref)),
  ["application-assistant-notice"],
  { revalidate: 86_400 },
);

export type AssistantContext = {
  opportunity: { title: string; buyer: string | null; deadline: string | null; place: string | null; description: string | null; criteria: string | null; constraints: string | null; budget: string | null };
  sources: string[];
  brief: TenderBrief | null;
  company: { name: string; description: string | null; references: string | null; certifications: string[]; employees: string | null; founded: number | null };
  stage: string;
};

/** Texte de contexte remis à l'assistant (avis, fiche synthèse, fiche entreprise). */
export async function buildAssistantContext(ctx: AssistantContext): Promise<string> {
  const idweb = ctx.sources.map((u) => boampId(u)).find(Boolean);
  const ted = idweb ? null : ctx.sources.map((u) => tedId(u)).find(Boolean);
  let notice: string | null = null;
  try {
    notice = idweb ? await noticeText("boamp", idweb) : ted ? await noticeText("ted", ted) : null;
  } catch {
    notice = null;
  }
  const o = ctx.opportunity;
  const parts = [
    `APPEL D'OFFRES : ${o.title}`,
    o.buyer ? `Acheteur : ${o.buyer}` : null,
    o.place ? `Lieu : ${o.place}` : null,
    o.deadline ? `Date limite de réponse : ${new Intl.DateTimeFormat("fr-FR", { dateStyle: "full", timeStyle: "short", timeZone: "Europe/Paris" }).format(new Date(o.deadline))}` : null,
    o.budget ? `Budget indiqué : ${o.budget}` : null,
    o.description ? `Description publiée :\n${o.description.slice(0, 6000)}` : null,
    o.criteria ? `Critères indiqués : ${o.criteria.slice(0, 2000)}` : null,
    o.constraints ? `Contraintes indiquées : ${o.constraints.slice(0, 2000)}` : null,
    notice ? `\nAVIS OFFICIEL (${idweb ? `BOAMP n° ${idweb}` : `TED n° ${ted}`}) :\n${notice}` : "\nAvis officiel complet non disponible : appuie-toi sur la description et la fiche synthèse.",
    ctx.brief ? `\nFICHE SYNTHÈSE (tirée de l'avis) :\n${JSON.stringify(ctx.brief).slice(0, 8000)}` : null,
    `\nFICHE DE L'ENTREPRISE QUI CANDIDATE :`,
    `Nom : ${ctx.company.name}`,
    ctx.company.description ? `Activité : ${ctx.company.description.slice(0, 1500)}` : null,
    ctx.company.references ? `Références : ${ctx.company.references.slice(0, 1500)}` : null,
    `Certifications déclarées : ${ctx.company.certifications.length ? ctx.company.certifications.join(", ") : "aucune renseignée"}`,
    ctx.company.employees ? `Effectif : ${ctx.company.employees}` : null,
    ctx.company.founded ? `Création : ${ctx.company.founded}` : null,
    `Avancement de la candidature : ${STAGE_LABEL[ctx.stage] ?? ctx.stage}`,
  ];
  return parts.filter(Boolean).join("\n");
}

const STAGE_LABEL: Record<string, string> = {
  DETECTED: "offre consultée, pas encore enregistrée",
  QUALIFIED: "à l'étude",
  INTERESTED: "gardée pour plus tard",
  RESPONSE_PREPARING: "en préparation",
  RESPONSE_SENT: "réponse déposée, en attente du résultat",
  DISCUSSION: "en discussion avec l'acheteur",
  NEGOTIATION: "en négociation",
  WON: "gagnée",
  LOST: "non retenue",
};

/** Nettoie la réponse (pas de mise en forme markdown dans l'interface). */
export function cleanAnswer(text: string): string {
  return text
    .replace(/\*\*(.+?)\*\*/g, "$1")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/^\s*[*•]\s+/gm, "- ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Réponse à une question, avec les derniers échanges pour garder le fil. */
export async function askAssistant(
  context: string,
  history: { question: string; answer: string }[],
  question: string,
  client?: Pick<Anthropic, "messages">,
): Promise<string | null> {
  if (!process.env.ANTHROPIC_API_KEY && !client) return null;
  const ai = client ?? new Anthropic({ timeout: 45_000, maxRetries: 1 });
  const messages: Anthropic.MessageParam[] = [];
  history.forEach((h, i) => {
    // Le contexte (long) est joint au premier message : il reste identique d'une question à l'autre
    messages.push({ role: "user", content: i === 0 ? [{ type: "text", text: context, cache_control: { type: "ephemeral" } }, { type: "text", text: h.question }] : h.question });
    messages.push({ role: "assistant", content: h.answer });
  });
  messages.push({ role: "user", content: history.length ? question : [{ type: "text", text: context, cache_control: { type: "ephemeral" } }, { type: "text", text: question }] });
  const res = await ai.messages.create({ model: REPORT_MODEL, max_tokens: 1200, system: ASSISTANT_SYSTEM, messages });
  if (res.stop_reason === "refusal") return null;
  const text = res.content.map((b) => (b.type === "text" ? b.text : "")).join("").trim();
  return text ? cleanAnswer(text).slice(0, 12_000) : null;
}

export const MEMOIR_SYSTEM = `Tu aides une PME ou un artisan français à rédiger UNE partie de son mémoire technique pour un appel d'offres public précis.
Règles strictes :
- Écris en français professionnel, clair et concret, à la première personne du pluriel (« nous »), adapté à CET acheteur et à CE besoin.
- Utilise UNIQUEMENT : les informations de l'entreprise (fiche + notes données par la personne), l'avis et la fiche synthèse fournis. N'invente JAMAIS de chiffre, d'effectif, de matériel, de référence client, de certification, de délai ou de garantie.
- Quand une information utile manque, écris à sa place « [À compléter : …] » en disant précisément quoi ajouter.
- Relie la réponse au critère de notation concerné : montre à l'acheteur pourquoi l'offre répond à son besoin.
- Présentation de mémoire professionnel : commence par 1 ou 2 phrases d'introduction, puis découpe en sous-parties numérotées à partir du numéro de la partie (pour la partie « 2. Moyens humains » : « 2.1 Organisation », « 2.2 Équipe »…), chacune sur sa propre ligne.
- Quand c'est utile (rôles, matériel, étapes, planning, déchets), présente l'information en tableau, au format « | Colonne | Colonne | », une ligne de tableau par ligne de texte, la première ligne étant l'en-tête. Les cases inconnues contiennent « [À compléter : …] ».
- Quand la partie répond à une exigence du dossier de l'acheteur, termine par une ligne « Référence DCE : … » citant le document ou la rubrique concernés, seulement s'ils sont connus.
- Phrases simples, listes à tirets si utile. Pas de titre de partie (il existe déjà), pas de markdown (#, **), pas de formule de politesse.
- 150 à 450 mots.`;

/** Rédige (ou améliore) une partie du mémoire technique à partir des notes de l'entreprise. */
export async function writeMemoirPart(
  context: string,
  part: { title: string; current: string; notes: string },
  client?: Pick<Anthropic, "messages">,
): Promise<string | null> {
  if (!process.env.ANTHROPIC_API_KEY && !client) return null;
  const ai = client ?? new Anthropic({ timeout: 45_000, maxRetries: 1 });
  const ask = `Partie à rédiger : « ${part.title} »

Texte actuel de cette partie (à améliorer, peut contenir des [À compléter]) :
${part.current || "(vide)"}

Informations données par l'entreprise pour cette partie :
${part.notes || "(aucune : améliore seulement le texte actuel, sans rien ajouter d'inventé)"}

Écris uniquement le nouveau texte de cette partie.`;
  const res = await ai.messages.create({
    model: REPORT_MODEL,
    max_tokens: 1500,
    system: MEMOIR_SYSTEM,
    messages: [{ role: "user", content: [{ type: "text", text: context, cache_control: { type: "ephemeral" } }, { type: "text", text: ask }] }],
  });
  if (res.stop_reason === "refusal") return null;
  const text = res.content.map((b) => (b.type === "text" ? b.text : "")).join("").trim();
  return text ? text.replace(/\*\*/g, "").replace(/^#+\s*/gm, "").slice(0, 6000) : null;
}

export const MEMOIR_FILL_SYSTEM = `Tu prépares une PREMIÈRE PROPOSITION de mémoire technique pour une PME ou un artisan français qui répond à UN appel d'offres public précis. La personne relira et modifiera tout.
Règles strictes :
- Français professionnel, simple et concret, « nous », adapté à CET acheteur et à CE besoin.
- Utilise UNIQUEMENT la fiche de l'entreprise, l'avis et la fiche synthèse fournis. N'invente JAMAIS d'effectif, de chiffre, de nom de personne, de marque, de référence client, de certification, de label ou de garantie.
- Tu peux proposer des méthodes, étapes, rôles, matériels et mesures HABITUELS pour ce type de prestation, formulés comme des engagements raisonnables (sans chiffre inventé).
- Quand une information précise manque (nombre, durée, nom), écris « [À compléter : …] » à sa place.
- ADAPTE CHAQUE RUBRIQUE À CETTE OFFRE : reprends les mots de l'acheteur, ses attentes, ses contraintes (lieu, délais, horaires, sécurité) et surtout ses critères de jugement. Chaque étape, moyen ou mesure doit répondre à un besoin précis de l'avis. Rien de passe-partout.
- L'intro reformule le besoin de l'acheteur, cite les critères de jugement s'ils sont connus et annonce comment le mémoire y répond point par point.
- Si l'entreprise a des références ou certifications dans sa fiche, relie-les explicitement au besoin.
- Pas de markdown, pas de titre.
Réponds UNIQUEMENT par un objet JSON valide, sans texte autour, de la forme :
{"intro":"6 à 10 phrases : ce que veut l'acheteur et comment nous y répondons",
"team":[{"role":"","missions":"","presence":""}],
"equipment":[{"item":"","qty":"","use":""}],
"steps":[{"step":"","detail":"4 à 7 phrases concrètes : qui fait quoi, comment, avec quel matériel, quels contrôles"}],
"planning":[{"task":"même intitulé qu'une étape","from":"","to":""}],
"environment":"5 à 8 tirets",
"safety":"5 à 8 tirets",
"quality":"5 à 8 tirets : interlocuteur, contrôles, comptes rendus, gestion des imprévus et réclamations"}
Le mémoire doit être complet et détaillé, comme un mémoire professionnel de plusieurs pages. team : 3 à 5 rôles ; equipment : 4 à 8 lignes (qty « [À compléter] » si inconnu) ; steps : 5 à 8 étapes ; planning : laisse from et to vides.`;

export type MemoirSuggestion = {
  intro?: string;
  team?: { role: string; missions: string; presence: string }[];
  equipment?: { item: string; qty: string; use: string }[];
  steps?: { step: string; detail: string }[];
  planning?: { task: string; from: string; to: string }[];
  environment?: string;
  safety?: string;
  quality?: string;
};

/** Lit la réponse JSON de l'assistant (tolère du texte autour) et ne garde que des champs propres. */
export function parseMemoirSuggestion(raw: string): MemoirSuggestion | null {
  const a = raw.indexOf("{");
  const b = raw.lastIndexOf("}");
  if (a < 0 || b <= a) return null;
  let j: Record<string, unknown>;
  try {
    j = JSON.parse(raw.slice(a, b + 1));
  } catch {
    return null;
  }
  const s = (x: unknown, max = 2000) => (typeof x === "string" ? x.replace(/\*\*/g, "").trim().slice(0, max) : "");
  const rows = <K extends string>(x: unknown, keys: K[], max: number) =>
    Array.isArray(x)
      ? x
          .filter((r) => r && typeof r === "object")
          .slice(0, max)
          .map((r) => Object.fromEntries(keys.map((k) => [k, s((r as Record<string, unknown>)[k], 600)])) as Record<K, string>)
          .filter((r) => s(r[keys[0]]))
      : [];
  return {
    intro: s(j.intro),
    team: rows(j.team, ["role", "missions", "presence"], 6),
    equipment: rows(j.equipment, ["item", "qty", "use"], 8),
    steps: rows(j.steps, ["step", "detail"], 8),
    planning: rows(j.planning, ["task", "from", "to"], 8),
    environment: s(j.environment),
    safety: s(j.safety),
    quality: s(j.quality),
  };
}

/** Première proposition de toutes les rubriques du mémoire, à partir de l'entreprise et de l'appel d'offres. */
export async function suggestMemoir(context: string, client?: Pick<Anthropic, "messages">): Promise<MemoirSuggestion | null> {
  if (!process.env.ANTHROPIC_API_KEY && !client) return null;
  const ai = client ?? new Anthropic({ timeout: 120_000, maxRetries: 1 });
  const res = await ai.messages.create({
    model: REPORT_MODEL,
    max_tokens: 5000,
    system: MEMOIR_FILL_SYSTEM,
    messages: [{ role: "user", content: [{ type: "text", text: context, cache_control: { type: "ephemeral" } }, { type: "text", text: "Prépare la proposition de mémoire technique, en JSON uniquement." }] }],
  });
  if (res.stop_reason === "refusal") return null;
  return parseMemoirSuggestion(res.content.map((b) => (b.type === "text" ? b.text : "")).join(""));
}

/** Une partie du mémoire complet : longue, détaillée, au format lu par la mise en page PDF. */
export async function writeMemoirPartText(context: string, rubriques: string, n: number, me: { name: string | null; role: string | null }, client?: Pick<Anthropic, "messages">): Promise<string | null> {
  if (!process.env.ANTHROPIC_API_KEY && !client) return null;
  const part = MEMOIR_PARTS[n - 1];
  if (!part) return null;
  const ai = client ?? new Anthropic({ timeout: 150_000, maxRetries: 1 });
  const res = await ai.messages.create({
    model: REPORT_MODEL,
    max_tokens: 6000,
    system: MEMOIR_FULL_SYSTEM,
    messages: [
      {
        role: "user",
        content: [
          { type: "text", text: context, cache_control: { type: "ephemeral" } },
          {
            type: "text",
            text: `Rubriques déjà remplies par l'entreprise (à reprendre et développer) :\n${rubriques}\n\nPersonne qui prépare la candidature : ${me.name ?? "[À compléter : nom]"}${me.role ? `, ${me.role}` : ""}.\n\nRédige la partie ${n} « ${part.title} ». Plan à suivre : ${part.outline}`,
          },
        ],
      },
    ],
  });
  if (res.stop_reason === "refusal") return null;
  const raw = res.content.map((b) => (b.type === "text" ? b.text : "")).join("").trim();
  return raw.length > 200 ? cleanMemoirPart(raw, n, part.title) : null;
}
