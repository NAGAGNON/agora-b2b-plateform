import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { incomingConversations, notAProspect } from "@/lib/campaign-messages";
import { ownWebsite } from "@/lib/outreach/own-website";
import { allRows, rowsByIds } from "@/lib/supabase/all-rows";

type Db = ReturnType<typeof createAdminClient>;
const DAY = 86_400_000;
export const parisDay = (d: Date | string) => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris" }).format(new Date(d));

export type ContactedState = "sent" | "read" | "clicked" | "member";
export type Contacted = {
  at: string;
  name: string;
  city: string | null;
  activity: string | null;
  /** Site officiel (entreprises de la base), pour les recontacter */
  website?: string | null;
  state: ContactedState;
  readAt: string | null;
  campaignId: string;
  campaignLabel: string;
};
export type DayPoint = { day: string; sent: number; read: number; clicked: number };
export type CampaignSummary = {
  id: string;
  label: string;
  status: string;
  daily: number;
  startsAt: string | null;
  endsAt: string | null;
  sent: number;
  read: number;
  clicked: number;
};
export type Hub = {
  contacted: Contacted[];
  days: DayPoint[];
  totals: { sent: number; read: number; clicked: number; messages: number; members: number };
  today: { sent: number; read: number; clicked: number; messages: number; list: Contacted[] };
  yesterday: { sent: number; read: number; clicked: number };
  campaigns: CampaignSummary[];
  liveDaily: number;
};

/**
 * Tableau de bord « Prospection » d'une entreprise : toutes ses campagnes de visibilité réunies,
 * à partir des données réelles (présentations, e-mails envoyés, ouvertures, clics, messages reçus).
 */
export async function loadHub(companyId: string, labels: (t: unknown, opportunityId: string | null) => string, days = 30, db: Db = createAdminClient()): Promise<Hub> {
  const { data: boosts } = await db
    .from("visibility_boosts")
    .select("id, status, daily_presentations, starts_at, ends_at, targeting, opportunity_id")
    .eq("company_id", companyId)
    .not("status", "in", "(REJECTED)")
    .order("created_at", { ascending: false })
    .limit(30);
  const list = boosts ?? [];
  const ids = list.map((b) => b.id);
  const [rows, { data: camps }, excluded] = await Promise.all([
    ids.length
      ? allRows((x, y) =>
          db
            .from("boost_presentations")
            .select("boost_id, created_at, prospect_id, presented_to")
            .in("boost_id", ids)
            .order("created_at", { ascending: false })
            .order("id")
            .range(x, y),
        )
      : Promise.resolve([]),
    ids.length ? db.from("outreach_campaigns").select("id, boost_id").eq("kind", "BOOST").in("boost_id", ids) : Promise.resolve({ data: [] }),
    notAProspect(db, companyId),
  ]);
  const campOf = new Map((camps ?? []).map((c) => [c.boost_id!, c.id]));
  const campIds = (camps ?? []).map((c) => c.id);
  const prospectIds = [...new Set(rows.map((r) => r.prospect_id).filter((x): x is string => Boolean(x)))];
  const companyIds = [...new Set(rows.map((r) => r.presented_to).filter((x): x is string => Boolean(x)))];
  const [prospects, recips, cos] = await Promise.all([
    rowsByIds(prospectIds, (part) => db.from("outreach_prospects").select("id, name, city, naf_label, website").in("id", part)),
    campIds.length
      ? rowsByIds(prospectIds, (part) => db.from("outreach_recipients").select("campaign_id, prospect_id, opened_at, clicked_at").in("campaign_id", campIds).in("prospect_id", part))
      : Promise.resolve([]),
    rowsByIds(companyIds, (part) => db.from("companies").select("id, name, city").in("id", part)),
  ]);
  const pr = new Map(prospects.map((p) => [p.id, p]));
  const co = new Map(cos.map((c) => [c.id, c]));
  const rc = new Map(recips.map((r) => [`${r.campaign_id}:${r.prospect_id}`, r]));
  const boostById = new Map(list.map((b) => [b.id, b]));

  const contacted: Contacted[] = rows.map((r) => {
    const b = boostById.get(r.boost_id)!;
    const campaignLabel = labels(b.targeting, b.opportunity_id);
    if (r.prospect_id) {
      const p = pr.get(r.prospect_id);
      const x = rc.get(`${campOf.get(r.boost_id)}:${r.prospect_id}`);
      return {
        at: r.created_at,
        name: p?.name ?? "Entreprise",
        city: p?.city ?? null,
        activity: p?.naf_label ?? null,
        website: ownWebsite(p?.website),
        state: x?.clicked_at ? "clicked" : x?.opened_at ? "read" : "sent",
        readAt: x?.opened_at ?? x?.clicked_at ?? null,
        campaignId: r.boost_id,
        campaignLabel,
      };
    }
    const c = r.presented_to ? co.get(r.presented_to) : undefined;
    return { at: r.created_at, name: c?.name ?? "Entreprise inscrite", city: c?.city ?? null, activity: null, state: "member", readAt: null, campaignId: r.boost_id, campaignLabel };
  });

  const now = Date.now();
  const dayKeys = Array.from({ length: days }, (_, i) => parisDay(new Date(now - (days - 1 - i) * DAY)));
  const byDay = new Map(dayKeys.map((d) => [d, { day: d, sent: 0, read: 0, clicked: 0 }]));
  for (const c of contacted) {
    const p = byDay.get(parisDay(c.at));
    if (!p) continue;
    p.sent++;
    if (c.state === "read" || c.state === "clicked") p.read++;
    if (c.state === "clicked") p.clicked++;
  }
  const today = parisDay(new Date(now));
  const yesterday = parisDay(new Date(now - DAY));
  const firstStart = list.map((b) => b.starts_at).filter((x): x is string => Boolean(x)).sort()[0];
  const countMessages = (since: string) => incomingConversations(db, companyId, since, excluded);
  const startToday = new Date(`${today}T00:00:00`).toISOString();
  const [messages, messagesToday] = firstStart ? await Promise.all([countMessages(firstStart), countMessages(startToday)]) : [0, 0];

  const isRead = (c: Contacted) => c.state === "read" || c.state === "clicked";
  const ofDay = (d: string) => contacted.filter((c) => parisDay(c.at) === d);
  const readOn = (d: string) => contacted.filter((c) => c.readAt && parisDay(c.readAt) === d);
  const todayList = ofDay(today);
  const yList = ofDay(yesterday);
  return {
    contacted,
    days: dayKeys.map((d) => byDay.get(d)!),
    totals: {
      sent: contacted.filter((c) => c.state !== "member").length,
      read: contacted.filter(isRead).length,
      clicked: contacted.filter((c) => c.state === "clicked").length,
      messages,
      members: contacted.filter((c) => c.state === "member").length,
    },
    today: { sent: todayList.length, read: readOn(today).length, clicked: todayList.filter((c) => c.state === "clicked").length, messages: messagesToday, list: todayList },
    yesterday: { sent: yList.length, read: readOn(yesterday).length, clicked: yList.filter((c) => c.state === "clicked").length },
    campaigns: list.map((b) => {
      const mine = contacted.filter((c) => c.campaignId === b.id);
      return {
        id: b.id,
        label: labels(b.targeting, b.opportunity_id),
        status: b.status,
        daily: b.daily_presentations,
        startsAt: b.starts_at,
        endsAt: b.ends_at,
        sent: mine.length,
        read: mine.filter(isRead).length,
        clicked: mine.filter((c) => c.state === "clicked").length,
      };
    }),
    liveDaily: list.filter((b) => b.status === "ACTIVE" || b.status === "PENDING").reduce((t, b) => t + b.daily_presentations, 0),
  };
}
