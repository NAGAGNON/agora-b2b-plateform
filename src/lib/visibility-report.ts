import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { sendEmail } from "@/lib/email/send";
import { escapeHtml } from "@/lib/email/escape";
import { C, button, note, shell } from "@/lib/email/design";
import { siteUrl } from "@/lib/seo";
import { logServerError } from "@/lib/errors";
import { isCampaignPauseDay } from "@/lib/weekend";

type Db = ReturnType<typeof createAdminClient>;

/** Une entreprise à qui la campagne a présenté l'entreprise cliente. */
export type Presented = {
  at: string;
  name: string;
  city: string | null;
  channel: "MEMBER" | "PROSPECT";
  /** E-mail : envoyé, lu, ou la fiche a été ouverte depuis l'e-mail. Espace membre : présentée. */
  state: "presented" | "sent" | "read" | "clicked";
};

/** Entreprise qui a ouvert la fiche du client depuis notre e-mail : à relancer par le client. */
export type FollowUp = {
  name: string;
  city: string | null;
  email: string;
  phone: string | null;
  viewedAt: string;
  website?: string | null;
  /** Fiche de contexte avant un appel : activité, marchés publics gagnés (rien d'inventé) */
  activity?: string | null;
  awards?: number;
  meeting?: boolean;
};

/** Entonnoir de la campagne (méthode lemlist) : de l'entreprise contactée au rendez-vous. */
export type Funnel = { contacted: number; delivered: number; clicked: number; replied: number; introductions: number; meetings: number };

export type CampaignReport = {
  presented: Presented[];
  /** Ont ouvert la fiche (clic depuis l'e-mail), la plus récente d'abord */
  followUps: FollowUp[];
  read: number;
  clicked: number;
  messages: number;
  /** Demandes de mise en relation (bouton de la fiche, coordonnées transmises avec accord) */
  introductions: number;
  /** « Cela pourrait m'intéresser plus tard » (rien n'est transmis) */
  later: number;
  /** Ont répondu à l'e-mail de la campagne (hors réponses automatiques), la plus récente d'abord */
  replies?: FollowUp[];
  funnel?: Funnel;
};

/** Tout ce que la campagne a fait, depuis son démarrage (ou depuis une date), à partir des données réelles. */
export async function campaignReport(
  db: Db,
  b: { id: string; company_id: string; starts_at: string | null },
  since?: string,
): Promise<CampaignReport> {
  const from = since ?? b.starts_at ?? new Date(0).toISOString();
  const [{ data: pres }, { data: camp }, { data: members }] = await Promise.all(
    [
      db
        .from("boost_presentations")
        .select("created_at, presented_to, prospect_id, channel")
        .eq("boost_id", b.id)
        .gte("created_at", from)
        .order("created_at", { ascending: false })
        .limit(2000),
      db
        .from("outreach_campaigns")
        .select("id")
        .eq("kind", "BOOST")
        .eq("boost_id", b.id)
        .maybeSingle(),
      db
        .from("company_members")
        .select("user_id")
        .eq("company_id", b.company_id),
    ],
  );
  const rows = pres ?? [];
  const companyIds = [
    ...new Set(
      rows.map((r) => r.presented_to).filter((x): x is string => Boolean(x)),
    ),
  ];
  const prospectIds = [
    ...new Set(
      rows.map((r) => r.prospect_id).filter((x): x is string => Boolean(x)),
    ),
  ];
  const [{ data: cos }, { data: pros }, { data: recips }] = await Promise.all([
    companyIds.length
      ? db.from("companies").select("id, name, city").in("id", companyIds)
      : Promise.resolve({
          data: [] as { id: string; name: string; city: string | null }[],
        }),
    prospectIds.length
      ? db
          .from("outreach_prospects")
          .select("id, name, city, email, website, phone, naf_label, activity, public_awards_count")
          .in("id", prospectIds)
      : Promise.resolve({
          data: [] as {
            id: string;
            name: string;
            city: string | null;
            email: string | null;
            website: string | null;
            phone: string | null;
            naf_label: string | null;
            activity: string | null;
            public_awards_count: number | null;
          }[],
        }),
    camp && prospectIds.length
      ? db
          .from("outreach_recipients")
          .select("prospect_id, opened_at, clicked_at, replied_at, refused_at, converted_at, status")
          .eq("campaign_id", camp.id)
          .in("prospect_id", prospectIds)
      : Promise.resolve({
          data: [] as {
            prospect_id: string;
            opened_at: string | null;
            clicked_at: string | null;
            replied_at: string | null;
            refused_at: string | null;
            converted_at: string | null;
            status: string;
          }[],
        }),
  ]);
  const co = new Map((cos ?? []).map((c) => [c.id, c]));
  const pr = new Map((pros ?? []).map((p) => [p.id, p]));
  const rc = new Map((recips ?? []).map((r) => [r.prospect_id, r]));
  const presented: Presented[] = rows.map((r) => {
    if (r.prospect_id) {
      const p = pr.get(r.prospect_id);
      const x = rc.get(r.prospect_id);
      return {
        at: r.created_at,
        name: p?.name ?? "Entreprise",
        city: p?.city ?? null,
        channel: "PROSPECT",
        state: x?.clicked_at ? "clicked" : x?.opened_at ? "read" : "sent",
      };
    }
    const c = r.presented_to ? co.get(r.presented_to) : undefined;
    return {
      at: r.created_at,
      name: c?.name ?? "Entreprise inscrite",
      city: c?.city ?? null,
      channel: "MEMBER",
      state: "presented",
    };
  });
  // Les messages de l'équipe LinkPro B2B (comptes internes) ne sont pas des entreprises qui écrivent au client.
  const { data: internalUsers } = await db
    .from("users")
    .select("id")
    .eq("is_internal", true);
  const memberIds = [
    ...(members ?? []).map((m) => m.user_id),
    ...(internalUsers ?? []).map((u) => u.id),
  ].filter(Boolean);
  const { count: messages } = await db
    .from("conversations")
    .select("id", { count: "exact", head: true })
    .or(
      `buyer_company_id.eq.${b.company_id},supplier_company_id.eq.${b.company_id}`,
    )
    .gte("created_at", from)
    .not(
      "created_by",
      "in",
      `(${memberIds.join(",") || "00000000-0000-0000-0000-000000000000"})`,
    );
  const followUps: FollowUp[] = [];
  for (const r of recips ?? []) {
    const p = pr.get(r.prospect_id);
    if (r.clicked_at && !r.refused_at && p?.email)
      followUps.push({
        name: p.name ?? "Entreprise",
        city: p.city ?? null,
        email: p.email.toLowerCase(),
        viewedAt: r.clicked_at,
        phone: p.phone ?? null,
        website: p.website ?? null,
        activity: p.activity ?? p.naf_label ?? null,
        awards: p.public_awards_count ?? 0,
        meeting: Boolean(r.converted_at),
      });
  }
  followUps.sort((a, b2) => b2.viewedAt.localeCompare(a.viewedAt));
  const replies: FollowUp[] = [];
  for (const r of recips ?? []) {
    const p = pr.get(r.prospect_id);
    // Un refus n'est jamais annoncé au client comme une réponse
    if (r.replied_at && !r.refused_at && r.replied_at >= from && p?.email)
      replies.push({
        name: p.name ?? "Entreprise",
        city: p.city ?? null,
        email: p.email.toLowerCase(),
        viewedAt: r.replied_at,
        phone: p.phone ?? null,
        website: p.website ?? null,
        activity: p.activity ?? p.naf_label ?? null,
        awards: p.public_awards_count ?? 0,
        meeting: Boolean(r.converted_at),
      });
  }
  replies.sort((a, b2) => b2.viewedAt.localeCompare(a.viewedAt));
  const [{ count: introductions }, { data: laterEv }] = await Promise.all([
    db
      .from("company_contacts")
      .select("id", { count: "exact", head: true })
      .eq("company_id", b.company_id)
      .not("outreach_recipient_id", "is", null)
      .in("kind", ["INTRO", "MESSAGE"])
      .gte("created_at", from),
    camp
      ? db
          .from("outreach_events")
          .select("recipient_id, meta")
          .eq("campaign_id", camp.id)
          .eq("type", "CONVERSION")
          .gte("created_at", from)
          .limit(2000)
      : Promise.resolve({
          data: [] as { recipient_id: string; meta: unknown }[],
        }),
  ]);
  const later = new Set(
    (laterEv ?? [])
      .filter(
        (e) => (e.meta as { kind?: string } | null)?.kind === "interest_later",
      )
      .map((e) => e.recipient_id),
  ).size;
  return {
    presented,
    followUps,
    // Plus de pixel de suivi : une ouverture d'e-mail n'est jamais comptée, seule la fiche ouverte compte
    read: presented.filter((p) => p.state === "clicked").length,
    clicked: presented.filter((p) => p.state === "clicked").length,
    // Messages sur LinkProB2B + réponses directes aux e-mails de la campagne
    messages:
      (messages ?? 0) + (recips ?? []).filter((r) => r.replied_at && !r.refused_at).length,
    introductions: introductions ?? 0,
    later,
    replies,
    funnel: {
      contacted: presented.filter((p) => p.channel === "PROSPECT").length,
      delivered: (recips ?? []).filter((r) => !["FAILED", "BOUNCED", "PENDING", "QUEUED", "SENDING", "EXCLUDED"].includes(r.status)).length,
      clicked: (recips ?? []).filter((r) => r.clicked_at).length,
      replied: (recips ?? []).filter((r) => r.replied_at && !r.refused_at).length,
      introductions: introductions ?? 0,
      meetings: (recips ?? []).filter((r) => r.converted_at).length,
    },
  };
}

/** Phrase honnête quand rien n'est parti : on dit pourquoi, et ce que l'entreprise peut faire. */
export function nothingReason(b: {
  ad_status: string | null;
  ad_title: string | null;
}): string {
  if (b.ad_title && b.ad_status === "REJECTED")
    return "Votre annonce attend une petite correction : tant qu'elle n'est pas corrigée, nous ne pouvons pas l'envoyer.";
  if (b.ad_title && b.ad_status === "PENDING_REVIEW")
    return "Votre annonce est en cours de relecture : les présentations par e-mail partent dès qu'elle est validée.";
  return "Aucune entreprise correspondant à votre ciblage n'était disponible sur ces jours. Élargir le ciblage (région, métier) aide à présenter votre entreprise plus souvent.";
}

/** Présentations par jour sur les 7 derniers jours (barres HTML : lisibles dans toutes les messageries, sans image). */
export function dailySeries(
  presented: { at: string }[],
  today = new Date(),
): { label: string; value: number }[] {
  const out: { label: string; value: number }[] = [];
  for (let d = 6; d >= 0; d--) {
    const day = new Date(today.getTime() - d * 86_400_000);
    const key = day.toISOString().slice(0, 10);
    out.push({
      label: day.toLocaleDateString("fr-FR", {
        weekday: "short",
        day: "numeric",
        timeZone: "Europe/Paris",
      }),
      value: presented.filter((p) => p.at.slice(0, 10) === key).length,
    });
  }
  return out;
}

/** Lecture des chiffres : uniquement des constats vrais et utiles, jamais de comparaison inventée. */
export function interpret(r: CampaignReport): string[] {
  const n = r.presented.length;
  const replies = (r.replies ?? []).length;
  const out: string[] = [];
  if (replies)
    out.push(
      `${replies > 1 ? `${replies} entreprises vous ont répondu` : "Une entreprise vous a répondu"} : ce sont vos meilleures pistes, répondez-leur dans la journée.`,
    );
  if (r.introductions)
    out.push(
      `${r.introductions > 1 ? `${r.introductions} entreprises demandent` : "Une entreprise demande"} explicitement à être mise en relation avec vous.`,
    );
  if (n && r.clicked)
    out.push(
      `${(Math.round((r.clicked / n) * 1000) / 10).toLocaleString("fr-FR")} % des entreprises présentées ont ouvert votre fiche (${r.clicked} sur ${n}).`,
    );
  const meetings = r.funnel?.meetings ?? 0;
  if (meetings)
    out.push(`${meetings > 1 ? `${meetings} rendez-vous obtenus` : "Un rendez-vous obtenu"} grâce à cette campagne.`);
  if (r.followUps.length)
    out.push(
      "Les entreprises qui ont ouvert votre fiche sans écrire s'y intéressent : c'est le bon moment pour un court e-mail de votre part.",
    );
  return out;
}

/**
 * E-mail de bilan (soirs de semaine) : court et précis. Les chiffres qui comptent, puis les entreprises à traiter
 * (réponses, fiches ouvertes) avec leur adresse, puis le lien vers le suivi. Pas d'ouverture d'e-mail comptée.
 */
export function renderVisibilityRecap(i: {
  company: string;
  days: number;
  report: CampaignReport;
  nothing: string | null;
  daysLeft: number | null;
  url: string;
}) {
  const base = siteUrl();
  const r = i.report;
  const n = r.presented.length;
  const replies = r.replies ?? [];
  const k = (v: number, one: string, many: string) =>
    `${v} ${v > 1 ? many : one}`;
  const subject = replies.length
    ? `${i.company} : ${k(replies.length, "entreprise vous a répondu", "entreprises vous ont répondu")}`
    : r.introductions
      ? `${i.company} : ${k(r.introductions, "demande", "demandes")} de mise en relation`
      : r.clicked
        ? `${i.company} : ${k(r.clicked, "entreprise a ouvert", "entreprises ont ouvert")} votre fiche`
        : n
          ? `${i.company} : ${k(n, "entreprise présentée", "entreprises présentées")}`
          : `${i.company} : le point sur votre campagne`;
  const h = (t: string) =>
    `<p style="margin:0 0 6px;font-size:15px;line-height:20px;font-weight:800;color:${C.navy}">${escapeHtml(t)}</p>`;
  const small = (t: string) =>
    `<p style="margin:0 0 8px;font-size:13px;line-height:19px;color:${C.slate}">${escapeHtml(t)}</p>`;
  const rows = (list: FollowUp[], max: number) =>
    `<p style="margin:0 0 18px;font-size:14px;line-height:22px;color:${C.slate}">${list
      .slice(0, max)
      .map(
        (f) =>
          `<strong style="color:${C.navy}">${escapeHtml(f.name)}</strong>${f.city ? ` · ${escapeHtml(f.city)}` : ""} · <a href="mailto:${escapeHtml(f.email)}" style="color:${C.navy}">${escapeHtml(f.email)}</a>`,
      )
      .join(
        "<br>",
      )}${list.length > max ? `<br>+ ${list.length - max} dans votre espace` : ""}</p>`;
  const series = dailySeries(r.presented);
  const max = Math.max(1, ...series.map((x) => x.value));
  const chart = n
    ? h("Présentations des 7 derniers jours") +
      `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 18px">${series
        .map(
          (x) =>
            `<tr><td width="62" style="padding:3px 8px 3px 0;font-size:12px;color:${C.muted};white-space:nowrap">${escapeHtml(x.label)}</td><td style="padding:3px 0"><table role="presentation" cellpadding="0" cellspacing="0" width="${Math.max(2, Math.round((x.value / max) * 100))}%"><tr><td height="14" style="background:${x.value ? C.teal : C.border};border-radius:0 4px 4px 0;font-size:0;line-height:0">&nbsp;</td></tr></table></td><td width="34" align="right" style="padding:3px 0 3px 8px;font-size:12px;font-weight:700;color:${C.navy}">${x.value}</td></tr>`,
        )
        .join("")}</table>`
    : "";
  const period = `${i.days > 1 ? `${i.days} derniers jours` : "Aujourd'hui"}`;
  const left =
    i.daysLeft !== null && i.daysLeft > 0
      ? ` · encore ${k(i.daysLeft, "jour", "jours")} de campagne`
      : "";
  const good = replies.length || r.introductions || r.followUps.length;
  const lead = good
    ? `<p style="margin:0 0 18px;font-size:16px;line-height:24px;color:${C.slate}">${escapeHtml(
        replies.length
          ? `${k(replies.length, "entreprise vous a répondu", "entreprises vous ont répondu")} après avoir découvert votre entreprise. Répondez-leur vite, tant que l'intérêt est là.`
          : r.introductions
            ? `${k(r.introductions, "entreprise demande", "entreprises demandent")} à être mise${r.introductions > 1 ? "s" : ""} en relation avec vous.`
            : `${k(r.followUps.length, "entreprise a ouvert", "entreprises ont ouvert")} votre fiche après notre présentation. ${r.followUps.length > 1 ? "Elles s'intéressent" : "Elle s'intéresse"} sûrement à vos services : c'est le bon moment pour lui écrire un court message.`,
      )}</p>`
    : "";
  const body = [
    lead,
    replies.length
      ? h(`Vous ont répondu (${replies.length})`) +
        small(
          "Leur réponse est dans votre boîte e-mail. Répondez-leur rapidement.",
        ) +
        rows(replies, 10)
      : "",
    r.introductions
      ? h(`Demandent une mise en relation (${r.introductions})`) +
        small("Leurs coordonnées sont dans votre messagerie LinkProB2B.")
      : "",
    r.followUps.length
      ? h(`À contacter : ${r.followUps.length > 1 ? "ont ouvert" : "a ouvert"} votre fiche`) +
        small("Présentez-vous en deux ou trois phrases et proposez un échange.") +
        rows(r.followUps, 10)
      : "",
    n
      ? `<p style="margin:8px 0 10px;font-size:13px;line-height:19px;color:${C.muted}">Votre campagne : ${escapeHtml(k(n, "entreprise présentée", "entreprises présentées"))} (${escapeHtml(period.toLowerCase())}${escapeHtml(left)})</p>`
      : small(`${period}${left}`),
    chart,
    n
      ? h("Entreprises présentées") +
        `<p style="margin:0 0 18px;font-size:14px;line-height:22px;color:${C.slate}">${r.presented
          .slice(0, 5)
          .map(
            (p) =>
              `${escapeHtml(p.name)}${p.city ? ` · ${escapeHtml(p.city)}` : ""}`,
          )
          .join("<br>")}${n > 5 ? `<br>+ ${n - 5} autres` : ""}</p>`
      : "",
    button("Voir ma campagne", i.url),
  ].join("");
  const html = shell({
    base,
    subject,
    preheader: good
      ? "Une entreprise s'intéresse à vous : voici qui contacter."
      : `${k(n, "entreprise présentée", "entreprises présentées")}`,
    kicker: "Campagne de visibilité",
    title: good ? `Bonne nouvelle, ${i.company}` : `Bilan de ${i.company}`,
    body,
    notes: note(
      escapeHtml(
        "Bilan envoyé les soirs de semaine où il y a du nouveau. Gérez vos e-mails dans votre espace, rubrique Paramètres.",
      ),
    ),
  });
  const list = (t: string, l: FollowUp[]) =>
    l.length
      ? [
          "",
          `${t} :`,
          ...l
            .slice(0, 10)
            .map(
              (f) => `${f.name}${f.city ? ` (${f.city})` : ""} : ${f.email}`,
            ),
        ]
      : [];
  const text = [
    `Bilan de ${i.company} (${period}${left})`,
    ...(good ? ["", lead.replace(/<[^>]+>/g, "").replace(/&#39;/g, "'")] : []),
    ...list("Vous ont répondu", replies),
    ...list("À contacter (ont ouvert votre fiche)", r.followUps),
    ...(n
      ? [
          "",
          `Votre campagne : ${k(n, "entreprise présentée", "entreprises présentées")}, dont :`,
          ...r.presented
            .slice(0, 5)
            .map((p) => `${p.name}${p.city ? ` (${p.city})` : ""}`),
        ]
      : []),
    "",
    `Voir ma campagne : ${i.url}`,
  ]
    .filter((x, idx, a) => x !== "" || a[idx - 1] !== "")
    .join("\n");
  return { subject, html, text };
}

const RECAP_MIN_GAP_MS = 20 * 3_600_000;

/** Jours d'envoi du bilan : du lundi au vendredi (heure de Paris). */
export function isRecapDay(now = new Date()): boolean {
  const day = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/Paris",
    weekday: "short",
  }).format(now);
  return day !== "Sat" && day !== "Sun";
}

/**
 * Bilan chaque soir du lundi au vendredi (choix du fondateur le 04/12) : pour chaque campagne en cours depuis au
 * moins 36 h, e-mail aux membres de l'entreprise qui acceptent les e-mails. Jamais le week-end ni les jours de fête.
 */
export async function sendVisibilityRecaps(
  db: Db = createAdminClient(),
  now = new Date(),
) {
  if (isCampaignPauseDay(now)) return { sent: 0, skipped: "week-end ou jour de fête" };
  if (!isRecapDay(now))
    return { sent: 0, skipped: "bilan du lundi au vendredi" };
  const { data: boosts } = await db
    .from("visibility_boosts")
    .select("id, company_id, starts_at, ends_at, ad_status, ad_title")
    .eq("status", "ACTIVE")
    .lte("starts_at", new Date(now.getTime() - 6 * 3_600_000).toISOString())
    .limit(100);
  let sent = 0;
  for (const b of boosts ?? []) {
    try {
      const { data: last } = await db
        .from("audit_logs")
        .select("created_at")
        .eq("action", "visibility.recap_sent")
        .eq("entity_id", b.id)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (
        last &&
        now.getTime() - new Date(last.created_at).getTime() < RECAP_MIN_GAP_MS
      )
        continue;
      const since = last?.created_at ?? b.starts_at!;
      const days = Math.max(
        1,
        Math.round((now.getTime() - new Date(since).getTime()) / 86_400_000),
      );
      const [{ data: co }, { data: members }, report] = await Promise.all([
        db.from("companies").select("name").eq("id", b.company_id).single(),
        db
          .from("company_members")
          .select(
            "user_id, users!inner(email, notify_email, notify_prefs, status, is_internal)",
          )
          .eq("company_id", b.company_id),
        campaignReport(db, b, since),
      ]);
      const to = (members ?? [])
        .map(
          (m) =>
            (Array.isArray(m.users) ? m.users[0] : m.users) as {
              email: string;
              notify_email: boolean;
              notify_prefs: Record<string, unknown> | null;
              status: string;
              is_internal: boolean;
            } | null,
        )
        .filter((u): u is NonNullable<typeof u> =>
          Boolean(
            u &&
            u.email &&
            u.notify_email &&
            u.status === "ACTIVE" &&
            (u.notify_prefs ?? {})["visibilite"] !== false,
          ),
        );
      // Bilan du soir seulement si au moins une entreprise a ouvert la fiche depuis le dernier bilan (dans la journée) :
      // sinon rien à dire, le « bilan du vendredi soir » suffit. On ne liste que ces nouvelles ouvertures.
      const dayStart = new Date(
        Math.max(new Date(since).getTime(), now.getTime() - 24 * 3_600_000),
      ).toISOString();
      report.followUps = report.followUps.filter((f) => f.viewedAt >= dayStart);
      // Du nouveau depuis le dernier bilan : fiche ouverte aujourd'hui, réponse ou demande de mise en relation
      if (
        !report.followUps.length &&
        !(report.replies ?? []).length &&
        !report.introductions
      )
        continue;
      // Rien d'envoyé alors que des présentations attendent d'être envoyées : le retard vient de chez nous,
      // pas du ciblage. Pas de bilan « 0 » trompeur : il partira une fois les présentations envoyées.
      if (!report.presented.length) {
        const { data: camp } = await db
          .from("outreach_campaigns")
          .select("id")
          .eq("kind", "BOOST")
          .eq("boost_id", b.id)
          .maybeSingle();
        const { count: waiting } = camp
          ? await db
              .from("outreach_recipients")
              .select("id", { count: "exact", head: true })
              .eq("campaign_id", camp.id)
              .in("status", ["PENDING", "QUEUED", "SENDING"])
          : { count: 0 };
        if (waiting) continue;
      }
      // Enregistré avant l'envoi : jamais deux bilans le même jour pour une campagne
      await db
        .from("audit_logs")
        .insert({
          action: "visibility.recap_sent",
          entity_type: "visibility_boost",
          entity_id: b.id,
          metadata: {
            recipients: to.length,
            presented: report.presented.length,
            read: report.read,
            messages: report.messages,
          },
        });
      if (!to.length) continue;
      const daysLeft = b.ends_at
        ? Math.max(
            0,
            Math.ceil(
              (new Date(b.ends_at).getTime() - now.getTime()) / 86_400_000,
            ),
          )
        : null;
      const msg = renderVisibilityRecap({
        company: co?.name ?? "votre entreprise",
        days,
        report,
        nothing: report.presented.length ? null : nothingReason(b),
        daysLeft,
        url: `${siteUrl()}/dashboard/visibilite/${b.id}`,
      });
      for (const u of to) {
        const r = await sendEmail({
          to: u.email,
          ...msg,
          bulk: true,
          idempotencyKey: `visibility-recap-${b.id}-${now.toISOString().slice(0, 10)}-${u.email}`,
        });
        if (r.status === "SENT") sent++;
        else
          logServerError(
            "visibility recap",
            new Error(r.error ?? "échec d'envoi"),
          );
      }
    } catch (e) {
      logServerError("visibility recap", e);
    }
  }
  return { sent };
}

/** Compte LinkProB2B (messagerie du fondateur) qui annonce la fonction « À relancer ». */
const TEAM_COMPANY_ID = "8357f5c1-d2a5-4f55-b419-f8fd88b6a305";
const TEAM_USER_ID = "800d1cd0-198b-47a5-8bae-29218e3e2124";

export const FOLLOW_UP_ANNOUNCE = (company: string, n: number) =>
  `Bonjour,\n\nBonne nouvelle pour ${company} : ${n > 1 ? `${n} entreprises ont` : "une entreprise a"} ouvert votre fiche depuis la présentation que nous leur avons envoyée.\n\nNous avons mis en place une nouvelle fonctionnalité pour que vous puissiez les relancer : ce sont des entreprises qui pourraient être intéressées par votre entreprise (partenariat, sous-traitance, prestation). N'hésitez pas à les contacter directement par e-mail pour leur proposer vos services.\n\nVous les trouvez dans votre espace, rubrique Visibilité, en ouvrant votre campagne : encadré « À relancer », avec l'adresse e-mail de chaque entreprise et un bouton pour lui écrire. À partir de maintenant, chaque soir où des entreprises ouvrent votre fiche (du lundi au vendredi), vous recevrez aussi le bilan de votre campagne avec les entreprises à relancer.\n\nBonne soirée,\nL'équipe LinkProB2B`;

/** Nombre d'entreprises qui ont ouvert la fiche du client depuis une campagne (clic dans l'e-mail). */
async function campaignOpenings(db: Db, boostId: string): Promise<number> {
  const { data: camp } = await db
    .from("outreach_campaigns")
    .select("id")
    .eq("kind", "BOOST")
    .eq("boost_id", boostId)
    .maybeSingle();
  if (!camp) return 0;
  const { count } = await db
    .from("outreach_recipients")
    .select("id", { count: "exact", head: true })
    .eq("campaign_id", camp.id)
    .not("clicked_at", "is", null);
  return count ?? 0;
}

/**
 * Dès qu'une entreprise ouvre la fiche d'un client depuis sa campagne : message personnel (une seule
 * fois par client) depuis la messagerie LinkProB2B, qui présente la liste « À relancer ».
 */
export async function announceFollowUps(
  db: Db = createAdminClient(),
  now = new Date(),
) {
  const { data: boosts } = await db
    .from("visibility_boosts")
    .select("id, company_id")
    .eq("status", "ACTIVE")
    .neq("company_id", TEAM_COMPANY_ID)
    .limit(200);
  let sent = 0;
  const done = new Set<string>();
  for (const b of boosts ?? []) {
    if (done.has(b.company_id)) continue;
    try {
      const n = await campaignOpenings(db, b.id);
      if (!n) continue;
      done.add(b.company_id);
      const { data: already } = await db
        .from("audit_logs")
        .select("id")
        .eq("action", "visibility.followup_announced")
        .eq("entity_id", b.company_id)
        .limit(1)
        .maybeSingle();
      if (already) continue;
      const { data: co } = await db
        .from("companies")
        .select("name")
        .eq("id", b.company_id)
        .single();
      let { data: conv } = await db
        .from("conversations")
        .select("id")
        .eq("direct", true)
        .or(
          `and(buyer_company_id.eq.${TEAM_COMPANY_ID},supplier_company_id.eq.${b.company_id}),and(buyer_company_id.eq.${b.company_id},supplier_company_id.eq.${TEAM_COMPANY_ID})`,
        )
        .limit(1)
        .maybeSingle();
      if (!conv) {
        const r = await db
          .from("conversations")
          .insert({
            buyer_company_id: TEAM_COMPANY_ID,
            supplier_company_id: b.company_id,
            subject: "Vos entreprises à relancer",
            created_by: TEAM_USER_ID,
            direct: true,
          })
          .select("id")
          .single();
        if (r.error) throw r.error;
        conv = r.data;
      }
      // Enregistré avant l'envoi : jamais deux annonces au même client
      await db
        .from("audit_logs")
        .insert({
          action: "visibility.followup_announced",
          entity_type: "company",
          entity_id: b.company_id,
          metadata: { boost_id: b.id, openings: n },
        });
      const { error } = await db
        .from("messages")
        .insert({
          conversation_id: conv.id,
          sender_user_id: TEAM_USER_ID,
          sender_company_id: TEAM_COMPANY_ID,
          body: FOLLOW_UP_ANNOUNCE(co?.name ?? "votre entreprise", n),
        });
      if (error) throw error;
      await db
        .from("conversations")
        .update({ last_message_at: now.toISOString() })
        .eq("id", conv.id);
      sent++;
    } catch (e) {
      logServerError("visibility follow-up announce", e);
    }
  }
  return { sent };
}
