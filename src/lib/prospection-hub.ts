import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";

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
  const [{ data: pres }, { data: camps }, { data: members }] = await Promise.all([
    ids.length ? db.from("boost_presentations").select("boost_id, created_at, prospect_id, presented_to").in("boost_id", ids).order("created_at", { ascending: false }).limit(10_000) : Promise.resolve({ data: [] }),
    ids.length ? db.from("outreach_campaigns").select("id, boost_id").eq("kind", "BOOST").in("boost_id", ids) : Promise.resolve({ data: [] }),
    db.from("company_members").select("user_id").eq("company_id", companyId),
  ]);
  const rows = pres ?? [];
  const campOf = new Map((camps ?? []).map((c) => [c.boost_id!, c.id]));
  const prospectIds = [...new Set(rows.map((r) => r.prospect_id).filter((x): x is string => Boolean(x)))];
  const companyIds = [...new Set(rows.map((r) => r.presented_to).filter((x): x is string => Boolean(x)))];
  const chunk = <T,>(a: T[], n: number) => Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, i * n + n));
  const prospects = (
    await Promise.all(chunk(prospectIds, 300).map((c) => db.from("outreach_prospects").select("id, name, city, naf_label, website").in("id", c)))
  ).flatMap((r) => r.data ?? []);
  const recips = (
    await Promise.all(
      chunk(prospectIds, 300).map((c) =>
        (camps ?? []).length
          ? db.from("outreach_recipients").select("campaign_id, prospect_id, opened_at, clicked_at").in("campaign_id", (camps ?? []).map((x) => x.id)).in("prospect_id", c)
          : Promise.resolve({ data: [] as { campaign_id: string; prospect_id: string; opened_at: string | null; clicked_at: string | null }[] }),
      ),
    )
  ).flatMap((r) => r.data ?? []);
  const { data: cos } = companyIds.length ? await db.from("companies").select("id, name, city").in("id", companyIds.slice(0, 1000)) : { data: [] };
  const pr = new Map(prospects.map((p) => [p.id, p]));
  const co = new Map((cos ?? []).map((c) => [c.id, c]));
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
        website: p?.website ?? null,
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
  const memberIds = (members ?? []).map((m) => m.user_id).filter(Boolean);
  const firstStart = list.map((b) => b.starts_at).filter((x): x is string => Boolean(x)).sort()[0];
  const countMessages = async (since: string) =>
    (
      await db
        .from("conversations")
        .select("id", { count: "exact", head: true })
        .or(`buyer_company_id.eq.${companyId},supplier_company_id.eq.${companyId}`)
        .gte("created_at", since)
        .not("created_by", "in", `(${memberIds.join(",") || "00000000-0000-0000-0000-000000000000"})`)
    ).count ?? 0;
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
