import { decodeEntities } from "@/lib/html-entities";
import "server-only";
import type { createAdminClient } from "@/lib/supabase/admin";
import { logServerError } from "@/lib/errors";
import { reportRecipients } from "@/lib/daily-report-email";
import { sendEmail } from "@/lib/email/send";
import { siteUrl } from "@/lib/seo";
import { renderEmail } from "@/lib/email/templates";
import { isFreeMail } from "@/lib/outreach/enrich";
import { prettyCity, prettyName } from "@/lib/outreach/names";
import { verifyRecipientToken } from "@/lib/outreach/token";
import { RETURN_LINK, addReplyReturn } from "@/lib/campaign-returns";
import { callScript, phoneIn, shortActivity } from "@/lib/campaign-returns-text";

type Db = ReturnType<typeof createAdminClient>;
type Received = { id: string; from: string; subject: string | null; created_at: string };

const CURSOR_KEY = "private.outreach_replies_cursor";
/** Réponses automatiques (absence, accusé de réception) : comptées à part, elles n'arrêtent pas la séquence (comme lemlist). */
const AUTO = /(r[ée]ponse automatique|automatic reply|auto[- ]?reply|autoreply|out of office|absen(t|ce)|accus[ée] de r[ée]ception|abwesenheit|undeliverable|non remis|delivery status|mail delivery|bien re[çc]u votre (?:message|demande|courriel|e-?mail|mail)|r[ée]ception de votre (?:message|demande|courriel|e-?mail|mail))/i;

export const isAutoReply = (subject: string | null | undefined) => AUTO.test(subject ?? "");
/**
 * Message d'absence envoyé sous l'objet normal (« Re: … ») : reconnu à l'en-tête technique Auto-Submitted (norme des
 * réponses automatiques), sinon à son texte. Une personne qui demande à être rappelée reste une vraie réponse.
 */
const ABSENCE = /\b(?:(?:je suis|nous sommes|je serai|nous serons|actuellement|sera|seront|est|sont)\s+(?:actuellement\s+|exceptionnellement\s+)?(?:absente?s?|en (?:cong[ée]s?|vacances)|ferm[ée]e?s?)\b|(?:bureaux?|agence|entreprise|soci[ée]t[ée]|cabinet|atelier)[^.!?\n]{0,40}\bferm[ée]e?s?\b)/i;
const ABSENCE_PERIOD = /(jusqu['’]?au|\bdu\s+(?:\w+\s+)?\d{1,2}|à partir du|mon retour|notre retour|de retour|r[ée]ouvr|reprendr|prendr(?:ai|ons) connaissance|traiter|dans les meilleurs d[ée]lais)/i;
const WANTS_CONTACT = /(rappelez-(?:moi|nous)|recontactez-(?:moi|nous)|(?:je suis|nous sommes) (?:tr[èe]s )?int[ée]ress|ça m['’]int[ée]resse|cela (?:m|nous )['’]?int[ée]resse|\?)/i;
/** Accusé de réception d'un standard : « Nous avons bien reçu votre courriel et mettons tout en œuvre pour vous répondre ». */
const RECEIPT = /nous avons bien re.{1,2}u votre (?:message|demande|courriel|e-?mail|mail)[^.]{0,220}(?:r[ée]pon|trait|d[ée]lai|recontact|revien)/i;
export function isAutoReplyMessage(text: string, headers?: Record<string, unknown> | null): boolean {
  const auto = Object.entries(headers ?? {}).find(([k]) => k.toLowerCase() === "auto-submitted")?.[1];
  if (typeof auto === "string" && auto.trim() && !/^no\b/i.test(auto.trim())) return true;
  // Répondeurs qui n'utilisent pas la norme (cPanel, o2switch…) : leurs propres en-têtes
  if (Object.entries(headers ?? {}).some(([k, v]) => /^x-auto(respond|reply|-response)/i.test(k) || (/^(x-)?precedence$/i.test(k) && /auto[_-]?reply/i.test(String(v))))) return true;
  // « ? » isolé d'un emoji mal décodé (« ???? ») : retiré avant de chercher une vraie question
  const t = text.replace(/\?{2,}/g, " ");
  return ((ABSENCE.test(t) && ABSENCE_PERIOD.test(t)) || RECEIPT.test(t)) && !WANTS_CONTACT.test(t);
}
/**
 * Filtres anti-spam « challenge-réponse » (Buzzee, Oryanoo, Mailinblack…) : un robot demande de valider l'expéditeur.
 * Ce n'est pas une réponse de l'entreprise : on ne la compte pas, on n'arrête pas la séquence, et on ne
 * remplit jamais le captcha (le message reste bloqué chez eux).
 */
const CHALLENGE = /(prot[ée]g[ée]e? (des spams|par)|anti-?spam|valider votre identit[ée]|d[ée]bloquer (votre|mon) (e-?)?mail|authentifi(cation|er) de votre (e-?)?mail|saisir le code|captcha|mail-?buzzee|oryanoo|mailinblack|vade ?secure|verify (your|that you)|confirm you are human)/i;
export const isSpamChallenge = (text: string) => CHALLENGE.test(text);
/** Refus ou demande de ne plus être contacté : on n'envoie pas le lien, on retire l'adresse des envois. */
const NEGATIVE = /(pas int[ée]ress|non,? merci|ne (plus |pas )?(me |nous )?(re)?contacte|d[ée]sinscri|retirez|supprimez|unsubscribe|aucun besoin|pas (de |ce type de |ce genre de |d['’]autres? )?besoins?|(?:ne|n['’]) ?(?:souhait\w+|recherch\w+|cherch\w+) pas|pas concern|^\s*(non|stop)\b)/i;
export const isNegativeReply = (text: string) => NEGATIVE.test(text);
/** Intérêt explicite (et pas une question) : seul cas où l'on envoie automatiquement la page de mise en relation. */
const POSITIVE = /(\boui\b|int[ée]ress[ée]e?s?\b|volontiers|avec plaisir|d'accord|\bok\b|pourquoi pas|appelez|rappelez|contactez|t[ée]l[ée]phonez|disponibles?\b|rendez-vous|\brdv\b|envoyez|un devis|faites-moi|faites nous|je veux bien|on veut bien|prendre contact avec|vous pouvez (?:me |nous )?(?:contacter|appeler|joindre)|ça m'int[ée]resse|cela m'int[ée]resse)/i;
const QUESTION = /(\?|^\s*(quel|quelle|quels|quelles|combien|comment|pourquoi|o[uù]|qui|est-ce|pouvez-vous|pourriez-vous|avez-vous|[êe]tes-vous|faites-vous)\b)/im;
export type ReplyKind = "POSITIVE" | "QUESTION" | "NEGATIVE";
/**
 * Refus → arrêt définitif. Intérêt explicite sans question → page de mise en relation envoyée.
 * Question, ou réponse ambiguë → aucune réponse automatique : le client répond lui-même (pas de
 * suppose que la personne accepte le contact).
 */
export function classifyReply(text: string): ReplyKind {
  if (NEGATIVE.test(text)) return "NEGATIVE";
  if (POSITIVE.test(text) && !QUESTION.test(text)) return "POSITIVE";
  return "QUESTION";
}
/** Numéro donné pour être appelé (« vous pouvez joindre M. Martin au 06 … »), pas celui de la signature. */
export function offeredPhone(text: string): string | null {
  const m = /(?:appel\w*|rappel\w*|joign\w*|joindre|contact\w*|t[ée]l[ée]phon\w*|num[ée]ro)\b[^.!?\n]{0,70}?((?:\+33 ?|0)[1-9](?:[ .-]?\d{2}){4})\b/i.exec(text);
  return m ? m[1].replace(/^\+33 ?/, "0").replace(/\D/g, "").replace(/(\d{2})(?=\d)/g, "$1 ") : null;
}
/** Garde la réponse elle-même (sans le message cité en dessous). */
export function replyExcerpt(text: string): string {
  const clean = decodeEntities(text);
  // Coupe l'historique cité, qu'il soit sur une nouvelle ligne ou collé à la réponse (« … ? Le 18 déc. 2026 à 08:34, X a écrit : »)
  const cut =
    clean.split(/\n(?:>|le .{5,80} a [ée]crit|on .{5,80} wrote|-{2,}\s*(message d'origine|original message)|de\s*:|from\s*:)|\s(?:le|on) \d{1,2}[^\n]{3,150}?(?:a [ée]crit|wrote)\s*:/i)[0] ?? "";
  return cut.replace(/\s+/g, " ").trim().slice(0, 400);
}
export const senderAddress = (from: string) => (from.match(/<([^>]+)>/)?.[1] ?? from).trim().toLowerCase();

/**
 * Méthode lemlist : une entreprise qui répond à un e-mail de campagne ne reçoit plus de relance.
 * Les réponses arrivent dans la boîte de réception de LinkProB2B (adresse de réponse des campagnes) ;
 * on les relie au destinataire, on arrête sa séquence et on compte la réponse.
 */
export async function detectReplies(db: Db): Promise<{ replies: number; auto: number }> {
  const key = process.env.RESEND_RECEIVING_KEY || process.env.RESEND_API_KEY; // clé « accès complet » requise pour lire la boîte de réception
  if (!key) return { replies: 0, auto: 0 };
  const { data: cur } = await db.from("platform_settings").select("value").eq("key", CURSOR_KEY).maybeSingle();
  const since = (cur?.value as { last?: string } | null)?.last ?? new Date(Date.now() - 3 * 86_400_000).toISOString();
  const res = await fetch("https://api.resend.com/emails/receiving?limit=100", { headers: { Authorization: `Bearer ${key}` }, cache: "no-store" });
  if (!res.ok) {
    logServerError("outreach replies", new Error(`Resend receiving ${res.status}`));
    return { replies: 0, auto: 0 };
  }
  const list = ((await res.json()) as { data?: Received[] }).data ?? [];
  const fresh = list.filter((m) => m.created_at > since).sort((a, b) => a.created_at.localeCompare(b.created_at));
  let replies = 0;
  let auto = 0;
  for (const m of fresh) {
    const email = senderAddress(m.from);
    if (!email.includes("@")) continue;
    const found = await findRecipient(db, key, m.id, email);
    if (!found) continue;
    const { r } = found;
    if (isAutoReply(m.subject)) {
      await db.from("outreach_events").insert({ recipient_id: r.id, campaign_id: r.campaign_id, type: "AUTO_REPLY", meta: { subject: (m.subject ?? "").slice(0, 120) } });
      await holdFollowUp(db, r.id);
      auto++;
      continue;
    }
    if (r.replied_at) continue;
    const now = new Date().toISOString();
    const { text: body, headers } = found.reply ?? (await fetchReply(key, m.id));
    if (isAutoReplyMessage(replyExcerpt(body), headers)) {
      await db.from("outreach_events").insert({ recipient_id: r.id, campaign_id: r.campaign_id, type: "AUTO_REPLY", meta: { subject: (m.subject ?? "").slice(0, 120), body: true } });
      await holdFollowUp(db, r.id);
      auto++;
      continue;
    }
    if (isSpamChallenge(body)) {
      await db.from("outreach_events").insert({ recipient_id: r.id, campaign_id: r.campaign_id, type: "AUTO_REPLY", meta: { subject: (m.subject ?? "").slice(0, 120), challenge: true } });
      auto++;
      continue;
    }
    const excerpt = replyExcerpt(body);
    const kind = classifyReply(excerpt);
    const negative = kind === "NEGATIVE";
    // Un numéro donné, même en signature : le client appelle, on n'envoie pas en plus la page de mise en relation
    // (Solaren, 15/12 : « Vous avez mon numéro. La passerelle de mise en relation m'interroge… »)
    const given = kind === "POSITIVE" ? (offeredPhone(excerpt) ?? phoneIn(excerpt)) : null;
    // Notre propre prospection : la personne a demandé l'annonce, on la lui envoie toujours (même avec un numéro en signature)
    const { data: camp } = await db.from("outreach_campaigns").select("kind").eq("id", r.campaign_id).maybeSingle();
    const phone = camp?.kind === "OWN" ? null : given;
    // Toute réponse arrête les relances. Intérêt explicite : on lui envoie la page de l'entreprise (étape 4,
    // mise en relation en un clic). Question ou réponse ambiguë : rien d'automatique, le client lui répond.
    // Refus : plus aucun e-mail, adresse retirée des envois.
    const pendingFollowUp = r.status === "PENDING" || r.status === "QUEUED";
    await db
      .from("outreach_recipients")
      .update({
        replied_at: m.created_at,
        ...(kind === "POSITIVE" && !phone
          ? { status: "PENDING", sequence_step: 4, priority: 2, attempts: 0 }
          : pendingFollowUp
            ? { status: "SENT", sequence_step: Math.max(1, (r.sequence_step ?? 2) - 1) }
            : {}),
        updated_at: now,
      })
      .eq("id", r.id);
    if (negative)
      await db.from("outreach_suppressions").upsert(
        [...new Set([email, (r.email ?? email).toLowerCase()])].map((value) => ({ kind: "EMAIL" as const, value, reason: "UNSUBSCRIBE" as const, note: "A répondu non à une campagne" })),
        { onConflict: "kind,value", ignoreDuplicates: true },
      );
    await db.from("outreach_events").insert({ recipient_id: r.id, campaign_id: r.campaign_id, type: "REPLY", meta: { subject: (m.subject ?? "").slice(0, 120), negative, kind } });
    await notifyClient(db, { campaignId: r.campaign_id, prospectId: r.prospect_id, recipientId: r.id, from: email, at: m.created_at }, excerpt, kind, phone).catch((e) => logServerError("outreach reply notify", e));
    await notifyFounder(db, r.campaign_id, r.prospect_id, excerpt, kind, m.id, given).catch((e) => logServerError("outreach reply founder", e));
    replies++;
  }
  if (fresh.length) await db.from("platform_settings").upsert({ key: CURSOR_KEY, value: { last: fresh[fresh.length - 1].created_at }, description: "Dernière réponse de prospect traitée" });
  return { replies, auto };
}

type Reply = { text: string; headers: Record<string, unknown> | null };
const RECIPIENT = "id, email, campaign_id, prospect_id, status, replied_at, sequence_step";

/**
 * Entreprise qui répond : par son adresse, sinon (réponse d'un collègue ou d'une autre adresse) par le lien personnel
 * du message cité, sinon par le domaine de l'entreprise s'il ne désigne qu'un seul destinataire récent.
 */
async function findRecipient(db: Db, key: string, messageId: string, email: string) {
  const { data: exact } = await db.from("outreach_recipients").select(RECIPIENT).eq("email", email).not("sent_at", "is", null).order("sent_at", { ascending: false }).limit(1);
  if (exact?.[0]) return { r: exact[0], reply: null as Reply | null };
  const domain = email.split("@")[1] ?? "";
  if (!domain || domain.endsWith("linkprob2b.com")) return null;
  const reply = await fetchReply(key, messageId);
  const id = verifyRecipientToken(/desinscription\/([\w.-]+)/.exec(reply.text)?.[1]);
  if (id) {
    const { data } = await db.from("outreach_recipients").select(RECIPIENT).eq("id", id).maybeSingle();
    if (data) return { r: data, reply };
  }
  if (isFreeMail(domain)) return null;
  const { data: same } = await db
    .from("outreach_recipients")
    .select(RECIPIENT)
    .ilike("email", `%@${domain.replace(/[%_]/g, "")}`)
    .gte("sent_at", new Date(Date.now() - 30 * 86_400_000).toISOString())
    .limit(2);
  return same?.length === 1 ? { r: same[0], reply } : null;
}

async function fetchReply(key: string, id: string): Promise<Reply> {
  try {
    const res = await fetch(`https://api.resend.com/emails/receiving/${id}`, { headers: { Authorization: `Bearer ${key}` }, cache: "no-store" });
    if (!res.ok) return { text: "", headers: null };
    const j = (await res.json()) as { text?: string | null; html?: string | null; headers?: Record<string, unknown> | null };
    return { text: j.text ?? (j.html ?? "").replace(/<br\s*\/?>/gi, "\n").replace(/<[^>]+>/g, " "), headers: j.headers ?? null };
  } catch {
    return { text: "", headers: null };
  }
}

/** Réponse automatique (absence) : la relance prévue est suspendue, elle repartira après le délai d'indisponibilité. */
async function holdFollowUp(db: Db, recipientId: string) {
  const { data: r } = await db.from("outreach_recipients").select("status, sequence_step").eq("id", recipientId).maybeSingle();
  if (!r || (r.status !== "PENDING" && r.status !== "QUEUED") || (r.sequence_step ?? 1) < 2 || (r.sequence_step ?? 1) > 3) return;
  await db.from("outreach_recipients").update({ status: "SENT", sequence_step: r.sequence_step - 1, updated_at: new Date().toISOString() }).eq("id", recipientId).in("status", ["PENDING", "QUEUED"]);
}

/** Le fondateur reçoit un e-mail à chaque vraie réponse d'une entreprise (les réponses automatiques n'en déclenchent pas). */
async function notifyFounder(db: Db, campaignId: string, prospectId: string, excerpt: string, kind: ReplyKind, receivedId: string, phone: string | null) {
  const { data: camp } = await db.from("outreach_campaigns").select("boost_id, kind").eq("id", campaignId).maybeSingle();
  const own = camp?.kind === "OWN";
  const [{ data: prospect }, boost] = await Promise.all([
    db.from("outreach_prospects").select("name, email, city").eq("id", prospectId).maybeSingle(),
    camp?.boost_id ? db.from("visibility_boosts").select("id, companies(name)").eq("id", camp.boost_id).maybeSingle().then((x) => x.data) : Promise.resolve(null),
  ]);
  const client = own ? "LinkProB2B" : ((boost?.companies as { name?: string } | null)?.name ?? "une campagne client");
  const who = prospect?.name ?? prospect?.email ?? "Une entreprise";
  const label = kind === "POSITIVE" ? "intéressée" : kind === "NEGATIVE" ? "refus" : "question ou réponse à lire";
  const action = own
    ? kind === "POSITIVE"
      ? `Nous lui envoyons automatiquement le lien de l'annonce.${phone ? ` Son numéro : ${phone}. Un appel de ta part aiderait beaucoup.` : ""}`
      : kind === "NEGATIVE"
        ? "Plus aucun e-mail ne lui sera envoyé."
        : "Aucune réponse automatique : réponds-lui directement à son adresse."
    : phone
      ? `Elle donne un numéro à appeler : ${phone}. Nous l'avons transmis au client.`
      : kind === "POSITIVE"
      ? "Nous lui avons envoyé automatiquement la page du client pour être mis en relation."
      : kind === "NEGATIVE"
        ? "Plus aucun e-mail ne lui sera envoyé."
        : "Aucune réponse automatique : nous avons transmis la question au client par e-mail pour qu'il réponde.";
  const link = own ? `${siteUrl()}/outreach/campagnes/${campaignId}` : boost?.id ? `${siteUrl()}/admin/visibilite` : `${siteUrl()}/admin`;
  const esc = (x: string) => x.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
  const lines = [`${who}${prospect?.city ? ` (${prospect.city})` : ""} a répondu à ${own ? "notre prospection" : `la campagne de ${client}`}.`, `Type : ${label}.`, excerpt ? `« ${excerpt.slice(0, 400)} »` : "", prospect?.email ? `Contact : ${prospect.email}` : "", action];
  const subject = `Réponse à une campagne : ${who} → ${client} (${label})`;
  for (const to of await reportRecipients()) {
    await sendEmail({
      to,
      subject,
      text: [...lines, "", link].filter(Boolean).join("\n"),
      html: `<div style="font-family:Arial,sans-serif;font-size:14px;line-height:22px;color:#0f172a">${lines.filter(Boolean).map((l) => `<p style="margin:0 0 10px">${esc(l)}</p>`).join("")}<p><a href="${link}" style="color:#0d9488;font-weight:600">Ouvrir l'administration</a></p></div>`,
      idempotencyKey: `campaign-reply-${receivedId}-${to}`,
      important: true,
    });
  }
}

type Origin = { campaignId: string; prospectId: string; recipientId: string; from: string; at: string };

async function notifyClient(db: Db, { campaignId, prospectId, recipientId, from, at }: Origin, excerpt: string, kind: ReplyKind, phone: string | null) {
  // Refus : rien à faire pour le client, on ne le dérange pas (l'adresse est déjà retirée des envois)
  if (kind === "NEGATIVE") return;
  const { data: camp } = await db.from("outreach_campaigns").select("boost_id").eq("id", campaignId).maybeSingle();
  if (!camp?.boost_id) return;
  const [{ data: boost }, { data: prospect }] = await Promise.all([
    db.from("visibility_boosts").select("id, company_id").eq("id", camp.boost_id).maybeSingle(),
    db.from("outreach_prospects").select("name, email, city, activity, naf_label, phone").eq("id", prospectId).maybeSingle(),
  ]);
  if (!boost) return;
  const { data: client } = await db.from("companies").select("name").eq("id", boost.company_id).maybeSingle();
  // Tâche à traiter dans l'espace du client (fenêtre à la connexion, rappels) jusqu'à ce qu'il indique la suite
  await addReplyReturn(db, { companyId: boost.company_id, recipientId, prospect, from, kind: kind === "QUESTION" ? "QUESTION" : "REPLY", excerpt, phone: phone ?? phoneIn(excerpt), at }).catch((e) => logServerError("outreach reply return", e));
  // La personne qui a répondu, parfois depuis une autre adresse que celle de la campagne
  const contact = from;
  const { data: members } = await db.from("company_members").select("user_id").eq("company_id", boost.company_id);
  const who = prettyName(prospect?.name ?? "Une entreprise").slice(0, 80);
  // Première réponse de la campagne : on le dit au client, c'est le résultat concret de sa campagne LinkProB2B
  const { data: campIds } = await db.from("outreach_campaigns").select("id").eq("boost_id", boost.id);
  const { count: replyCount } = await db.from("outreach_events").select("id", { count: "exact", head: true }).eq("type", "REPLY").in("campaign_id", (campIds ?? []).map((c) => c.id));
  const first = (replyCount ?? 0) <= 1;
  const rows = (members ?? []).map((m) => ({
    user_id: m.user_id,
    type: "campaign_reply",
    title: first ? `Première réponse à votre campagne : ${who}` : `${who} a répondu à votre campagne`,
    body: [excerpt ? `« ${excerpt.slice(0, 200)} »` : null, `Contact : ${contact}.`, phone ? `À appeler au ${phone}.` : kind === "POSITIVE" ? "Nous lui avons envoyé votre page pour être mis en relation." : kind === "QUESTION" ? "Répondez-lui directement à son adresse." : null].filter(Boolean).join(" "),
    link: RETURN_LINK,
  }));
  if (rows.length) await db.from("notifications").insert(rows);
  // E-mail au client avec la réponse : c'est à lui de répondre (question, tarifs) ou de rappeler (intérêt)
  const { data: users } = await db.from("users").select("id, email").in("id", (members ?? []).map((m) => m.user_id));
  const subject = first
    ? `Première réponse grâce à votre campagne LinkProB2B : ${who}`
    : kind === "QUESTION" ? `${who} vous pose une question (votre campagne LinkProB2B)` : phone ? `${who} attend votre appel` : `${who} souhaite échanger avec vous`;
  // Le métier et la ville de l'entreprise : le client sait tout de suite à qui il a affaire
  const about = [shortActivity(prospect?.activity ?? prospect?.naf_label ?? null), prospect?.city ? prettyCity(prospect.city) : ""].filter(Boolean).join(", ");
  const whoIs = about ? `${who} (${about})` : who;
  const intro =
    kind === "QUESTION"
      ? `${whoIs} a répondu à votre campagne avec une question. Répondez-lui directement : c'est vous qui connaissez vos tarifs et vos conditions.`
      : phone
        ? `${whoIs} a répondu à votre campagne et vous donne un numéro à appeler : ${phone}. Le plus efficace : appeler aujourd'hui.`
        : `${whoIs} a répondu à votre campagne et souhaite en savoir plus. Nous lui avons envoyé votre page pour la mise en relation. Le plus efficace : l'appeler ou lui écrire aujourd'hui.`;
  const paragraphs = [
    first ? "Bonne nouvelle : votre campagne de visibilité LinkProB2B vient d'obtenir sa première réponse." : "",
    intro,
    excerpt ? `Sa réponse : « ${excerpt.slice(0, 1500)} »` : "",
    `Son adresse : ${contact}`,
    `Que dire au téléphone ? « ${callScript(kind === "QUESTION" ? "QUESTION" : "REPLY", client?.name ?? "votre entreprise")} »`,
  ].filter(Boolean);
  const link = `${siteUrl()}/dashboard/visibilite/${boost.id}`;
  const mail = renderEmail({
    kicker: "Votre campagne de visibilité",
    title: first ? "Première réponse à votre campagne" : kind === "QUESTION" ? `${who} vous pose une question` : phone ? `${who} attend votre appel` : `${who} souhaite échanger avec vous`,
    paragraphs,
    cta: phone ? { label: `Appeler le ${phone}`, url: `tel:${phone.replace(/ /g, "")}` } : { label: "Lui répondre", url: `mailto:${contact}` },
    footer: `Ce retour vous attend aussi dans votre espace, avec la marche à suivre : ${siteUrl()}${RETURN_LINK}. Votre campagne : ${link}`,
  });
  for (const u of users ?? []) {
    if (!u.email) continue;
    await sendEmail({ to: u.email, subject, text: mail.text, html: mail.html, idempotencyKey: `campaign-reply-client-${prospectId}-${campaignId}-${u.id}`, important: true });
  }
  // Aussi dans la messagerie LinkPro, depuis le compte de l'équipe (une conversation par entreprise cliente)
  const msg = [...paragraphs, "L'équipe LinkProB2B"].join("\n\n");
  await postTeamMessage(db, boost.company_id, (members ?? []).map((m) => m.user_id), subject, msg).catch((e) => logServerError("outreach reply message", e));
}

const TEAM_COMPANY_ID = "8357f5c1-d2a5-4f55-b419-f8fd88b6a305";
const TEAM_USER_ID = "800d1cd0-198b-47a5-8bae-29218e3e2124";

/** Message de l'équipe dans la messagerie LinkPro (conversation directe existante, sinon nouvelle). */
async function postTeamMessage(db: Db, companyId: string, userIds: string[], subject: string, body: string) {
  if (companyId === TEAM_COMPANY_ID) return;
  const now = new Date().toISOString();
  const { data: conv0 } = await db
    .from("conversations")
    .select("id")
    .eq("direct", true)
    .or(`and(buyer_company_id.eq.${TEAM_COMPANY_ID},supplier_company_id.eq.${companyId}),and(buyer_company_id.eq.${companyId},supplier_company_id.eq.${TEAM_COMPANY_ID})`)
    .order("last_message_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  let convId = conv0?.id;
  if (!convId) {
    const { data: conv, error } = await db
      .from("conversations")
      .insert({ buyer_company_id: TEAM_COMPANY_ID, supplier_company_id: companyId, subject: subject.slice(0, 120), created_by: TEAM_USER_ID, direct: true, last_message_at: now })
      .select("id")
      .single();
    if (error) throw error;
    convId = conv.id;
  }
  const { error } = await db.from("messages").insert({ conversation_id: convId, sender_user_id: TEAM_USER_ID, sender_company_id: TEAM_COMPANY_ID, body });
  if (error) throw error;
  await db.from("conversations").update({ last_message_at: now }).eq("id", convId);
  // L'e-mail est déjà parti : simple notification dans l'espace, sans second e-mail
  for (const uid of userIds) {
    await db.rpc("notify_user", { p_user_id: uid, p_type: "new_message", p_title: "Nouveau message de LinkProB2B", p_body: subject.slice(0, 140), p_link: `/dashboard/messages/${convId}`, p_send_email: false });
  }
}
