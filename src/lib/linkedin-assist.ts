import type { SupabaseClient } from "@supabase/supabase-js";
import { prettyCity, prettyName } from "@/lib/outreach/names";
import { activitySentence, lowerFirst, tidyText } from "@/lib/outreach/pitch";
import { phoneIn } from "@/lib/campaign-returns-text";
import { allRows } from "@/lib/supabase/all-rows";

/**
 * LinkedIn assisté (méthode multicanal type lemlist, sans enfreindre les règles de LinkedIn) :
 * LinkProB2B choisit chaque jour les entreprises à inviter, prépare la recherche et rédige les messages ;
 * le client envoie lui-même depuis son compte, en un clic (message copié + LinkedIn ouvert), puis coche.
 * Aucun envoi automatique, aucune collecte de profils : le lien d'un profil n'est enregistré que si le client le colle.
 */

/** Invitations par jour : LinkedIn limite à une centaine par semaine, au-delà le compte est restreint. */
export const LINKEDIN_INVITES_PER_DAY = 15;
/** Tâches affichées en même temps : 10 minutes par jour au maximum. */
const MAX_ITEMS = 12;
const DAY = 86_400_000;

export type LinkedinStage = "VISIT" | "INVITE" | "WAITING" | "MESSAGE" | "FOLLOWUP" | "REPLIED" | "DONE" | "SKIPPED";

export type LinkedinItem = {
  recipientId: string;
  stage: "VISIT" | "INVITE" | "WAITING" | "MESSAGE" | "FOLLOWUP";
  company: string;
  city: string | null;
  contactName: string | null;
  /** Pourquoi elle est dans la liste aujourd'hui */
  signal: "replied" | "clicked" | "emailed";
  profileUrl: string | null;
  /** Numéro publié par l'entreprise (jamais surtaxé), avec la phrase d'ouverture */
  phone: string | null;
  callScript: string;
  searchPeopleUrl: string;
  searchCompanyUrl: string;
  searchWebUrl: string;
  message: string;
};

export type LinkedinStats = { meetings: number; invited: number; accepted: number; messaged: number; replied: number; invitesToday: number; cap: number };

export type Sender = {
  /** Personne qui signe (sinon le nom de l'entreprise) */
  person: string | null;
  company: string;
  activity: string | null;
  city: string | null;
  headline: string | null;
  points: string[];
  offer: string | null;
  slug: string | null;
  siteUrl: string;
};

const clip = (s: string, n: number) => (s.length <= n ? s : `${s.slice(0, n - 1).replace(/\s+\S*$/, "")}…`);
const lower1 = (s: string) => lowerFirst(tidyText(s));

/** Messages prêts à envoyer, courts et personnels (l'invitation tient dans les 300 caractères de LinkedIn). */
export function linkedinMessage(stage: LinkedinItem["stage"], to: { company: string; city: string | null; contactName: string | null }, from: Sender): string {
  const hello = to.contactName ? `Bonjour ${to.contactName.split(" ")[0]},` : "Bonjour,";
  const me = from.person ? `${from.person}, de ${prettyName(from.company)}` : prettyName(from.company);
  const what = from.activity ? lower1(from.activity) : null;
  const home = prettyCity(from.city);
  const where = home ? ` à ${home}` : "";
  const them = prettyName(to.company);
  const sign = from.person ? from.person.split(" ")[0] : prettyName(from.company);
  if (stage === "VISIT" || stage === "INVITE" || stage === "WAITING") {
    const txt = `${hello} je suis ${me}${what ? ` (${what}${where})` : where}. Je travaille avec des entreprises comme ${them}${prettyCity(to.city) ? ` à ${prettyCity(to.city)}` : ""} et serais ravi d'échanger avec vous ici. ${sign}`;
    return clip(txt, 300);
  }
  const fiche = from.slug ? `${from.siteUrl.replace(/\/$/, "")}/entreprises/${from.slug}` : null;
  if (stage === "MESSAGE") {
    const pitch = activitySentence({ names: [from.company, prettyName(from.company)], headline: from.headline }) ?? (what ? `Nous intervenons en ${what}.` : null);
    const point = from.points[0] ? ` ${tidyText(from.points[0]).replace(/\.$/, "")}.` : "";
    return [
      `${hello} merci d'avoir accepté mon invitation.`,
      pitch ? `${pitch}${point}` : null,
      `Si ${them} a un besoin de ce côté, aujourd'hui ou plus tard, je serais ravi d'en parler${from.offer ? ` (${lower1(from.offer.replace(/\.$/, ""))})` : ""}.`,
      fiche ? `Notre présentation : ${fiche}` : null,
      sign,
    ]
      .filter(Boolean)
      .join("\n\n");
  }
  return [
    `${hello} je me permets de revenir vers vous une dernière fois.`,
    `Un échange de 10 minutes pour voir si nous pouvons être utiles à ${them}${from.offer ? `, avec ${lower1(from.offer.replace(/\.$/, ""))}` : ""} ?`,
    "Si ce n'est pas le moment, aucun souci : bonne continuation.",
    sign,
  ].join("\n\n");
}

/** Numéro à appeler : format français, sans les numéros surtaxés en 08. */
export function callablePhone(raw: string | null | undefined): string | null {
  const n = phoneIn(raw ?? "");
  return n && !n.startsWith("08") ? n : null;
}

/** Phrase d'ouverture au téléphone après l'e-mail : courte, prête à lire. */
export function firstCallScript(from: Pick<Sender, "person" | "company" | "activity">): string {
  const who = from.person ? `${from.person}, de ${prettyName(from.company)}` : prettyName(from.company);
  return `Bonjour, ${who}. Je vous ai écrit il y a quelques jours pour vous proposer nos services${from.activity ? ` (${lower1(from.activity)})` : ""}. Qui s'occupe de ce sujet chez vous ?`;
}

/** Recherches ouvertes par le client dans son propre navigateur (aucune collecte de notre côté). */
export function linkedinSearches(company: string, city: string | null, contactName: string | null) {
  const name = prettyName(company);
  const people = contactName ? `${contactName} ${name}` : `${name} ${city ? prettyCity(city) : ""}`.trim();
  return {
    searchPeopleUrl: `https://www.linkedin.com/search/results/people/?keywords=${encodeURIComponent(people)}`,
    searchCompanyUrl: `https://www.linkedin.com/search/results/companies/?keywords=${encodeURIComponent(name)}`,
    // Recherche web des dirigeants sur LinkedIn (souvent plus rapide que la recherche LinkedIn)
    searchWebUrl: `https://www.google.com/search?q=${encodeURIComponent(`site:linkedin.com/in "${name}" ${contactName ? `"${contactName}"` : "(gérant OR dirigeant OR fondateur OR directeur OR président)"}${city ? ` ${prettyCity(city)}` : ""}`)}`,
  };
}

type StepRow = {
  recipient_id: string;
  stage: LinkedinStage;
  due_at: string;
  profile_url: string | null;
  invited_at: string | null;
  accepted_at: string | null;
  messaged_at: string | null;
  replied_at: string | null;
};

/** File LinkedIn du jour d'une campagne : tâches arrivées à échéance, puis nouvelles invitations (les plus chaudes d'abord). */
export async function linkedinQueue(db: SupabaseClient, boostId: string, campaignId: string | null, from: Sender, now = Date.now()): Promise<{ items: LinkedinItem[]; stats: LinkedinStats }> {
  const { data: stepsData } = await db
    .from("linkedin_steps")
    .select("recipient_id, stage, due_at, profile_url, invited_at, accepted_at, messaged_at, replied_at")
    .eq("boost_id", boostId);
  const steps = (stepsData ?? []) as StepRow[];
  // Début de la journée (heure de Paris)
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Paris", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" })
      .formatToParts(new Date(now))
      .map((x) => [x.type, Number(x.value)]),
  ) as { hour: number; minute: number; second: number };
  const startMs = now - ((parts.hour * 60 + parts.minute) * 60 + parts.second) * 1000;
  const invitesToday = steps.filter((s) => s.invited_at && new Date(s.invited_at).getTime() >= startMs).length;
  const stats: LinkedinStats = {
    meetings: 0,
    invited: steps.filter((s) => s.invited_at).length,
    accepted: steps.filter((s) => s.accepted_at).length,
    messaged: steps.filter((s) => s.messaged_at).length,
    replied: steps.filter((s) => s.replied_at).length,
    invitesToday,
    cap: LINKEDIN_INVITES_PER_DAY,
  };
  if (!campaignId) return { items: [], stats };
  const { count: meetings } = await db.from("outreach_recipients").select("id", { count: "exact", head: true }).eq("campaign_id", campaignId).not("converted_at", "is", null);
  stats.meetings = meetings ?? 0;

  const recips = await allRows((x, y) =>
    db
      .from("outreach_recipients")
      .select("id, prospect_id, sent_at, clicked_at, replied_at, unsubscribed_at, converted_at, status")
      .eq("campaign_id", campaignId)
      .not("sent_at", "is", null)
      .is("unsubscribed_at", null)
      // A répondu non : on ne propose pas de la relancer autrement
      .is("refused_at", null)
      .order("sent_at", { ascending: false })
      .order("id")
      .range(x, y),
  );
  const byId = new Map(recips.map((r) => [r.id as string, r]));
  const known = new Map(steps.map((s) => [s.recipient_id, s]));

  const due = steps
    .filter((s) => ["VISIT", "INVITE", "WAITING", "MESSAGE", "FOLLOWUP"].includes(s.stage) && new Date(s.due_at).getTime() <= now && byId.has(s.recipient_id))
    .sort((a, b) => a.due_at.localeCompare(b.due_at));
  const rank = (r: { replied_at: string | null; clicked_at: string | null }) => (r.replied_at ? 3 : r.clicked_at ? 2 : 1);
  const fresh = recips
    .filter((r) => !known.has(r.id) && !r.converted_at && r.status !== "BOUNCED" && (r.replied_at || r.clicked_at || now - new Date(r.sent_at as string).getTime() >= DAY))
    .sort((a, b) => rank(b) - rank(a) || String(b.sent_at).localeCompare(String(a.sent_at)));
  const room = Math.max(0, LINKEDIN_INVITES_PER_DAY - invitesToday);
  const pick = [
    ...due.map((s) => ({ id: s.recipient_id, step: s as StepRow | null })),
    ...fresh.slice(0, room).map((r) => ({ id: r.id as string, step: null as StepRow | null })),
  ].slice(0, MAX_ITEMS);
  if (!pick.length) return { items: [], stats };

  const prospectIds = pick.map((p) => byId.get(p.id)?.prospect_id).filter(Boolean) as string[];
  const { data: prospects } = await db.from("outreach_prospects").select("id, name, city, contact_name, phone").in("id", prospectIds);
  const pr = new Map((prospects ?? []).map((p) => [p.id as string, p]));
  const items: LinkedinItem[] = [];
  for (const p of pick) {
    const r = byId.get(p.id);
    const prospect = r ? pr.get(r.prospect_id as string) : null;
    if (!r || !prospect) continue;
    const stage = (p.step?.stage ?? "VISIT") as LinkedinItem["stage"];
    const contactName = typeof prospect.contact_name === "string" && prospect.contact_name.trim().split(/\s+/).length >= 2 ? prospect.contact_name.trim() : null;
    const to = { company: prospect.name as string, city: (prospect.city as string | null) ?? null, contactName };
    items.push({
      recipientId: p.id,
      stage,
      company: prettyName(to.company),
      city: to.city ? prettyCity(to.city) : null,
      contactName,
      signal: r.replied_at ? "replied" : r.clicked_at ? "clicked" : "emailed",
      profileUrl: p.step?.profile_url ?? null,
      phone: callablePhone(prospect.phone as string | null),
      callScript: firstCallScript(from),
      ...linkedinSearches(to.company, to.city, contactName),
      message: linkedinMessage(stage, to, from),
    });
  }
  return { items, stats };
}
