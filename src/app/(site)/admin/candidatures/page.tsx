import Link from "next/link";
import { requireAdmin } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { DashboardCard } from "@/components/ui/card";
import { formatDateTime } from "@/lib/format";
import { offersLabel } from "@/lib/award-format";
import { Bookmark, Eye, FolderOpen, Hammer, MessageCircleQuestion, Send, Trophy } from "lucide-react";
import { cn } from "@/lib/cn";
import { STEP_SHORT } from "@/lib/application-plan";

export const metadata = { title: "Candidatures" };
export const dynamic = "force-dynamic";

const DAY = 86_400_000;
const nowMs = () => Date.now();

const STAGE_LABEL: Record<string, string> = {
  QUALIFIED: "À l'étude",
  INTERESTED: "Gardée pour plus tard",
  RESPONSE_PREPARING: "En préparation",
  RESPONSE_SENT: "Réponse déposée",
  DISCUSSION: "En discussion",
  NEGOTIATION: "En négociation",
  WON: "Gagnée",
  LOST: "Non retenue",
};
const KIND_LABEL: Record<string, string> = { NOTE: "Note", START: "Préparation commencée", STEP: "Étape franchie", SENT: "Réponse déposée", WON: "Marché gagné", LOST: "Non retenue" };
const ANSWER_LABEL: Record<string, string> = {
  INTERESTED: "Oui, à suivre",
  PREPARING: "Oui, me guider",
  SENT: "J'ai déjà répondu",
  NOT_FOR_ME: "Pas pour moi / retirée",
  LATER: "Plus tard",
};

/**
 * Suivi des candidatures : combien d'offres sont découvertes avec « En savoir plus », gardées, préparées,
 * déposées et gagnées ; ce que les membres font chaque jour ; questions posées à l'assistant.
 * Entreprises de démonstration et comptes de l'équipe (vos tests) exclus. Données internes, aucune action.
 */
export default async function AdminApplicationsPage(props: PageProps<"/admin/candidatures">) {
  const sp = await props.searchParams;
  await requireAdmin();
  const db = createAdminClient();
  const now = nowMs();
  const since30 = new Date(now - 30 * DAY).toISOString();
  const since7 = new Date(now - 7 * DAY).toISOString();

  const [{ data: items }, { data: prompts }, { data: journal }, { data: questions }] = await Promise.all([
    db
      .from("pipeline_items")
      .select("stage, created_at, updated_at, updated_by, work_started_at, submitted_at, guide_done, docs_done, draft, award, company_id, opportunity_id, companies!inner(name, is_demo)")
      .in("stage", Object.keys(STAGE_LABEL) as never)
      .eq("companies.is_demo", false)
      .order("updated_at", { ascending: false })
      .limit(2000),
    db.from("application_prompts").select("answer, reason, updated_at, user_id").gte("updated_at", since30).limit(2000),
    db.from("application_journal").select("kind, body, created_at, company_id, opportunity_id, user_id").gte("created_at", since30).order("created_at", { ascending: false }).limit(3000),
    db.from("application_questions").select("question, answer, created_at, company_id, opportunity_id, user_id").order("created_at", { ascending: false }).limit(500),
  ]);

  // Entreprises de l'équipe (un membre marqué « interne », comme le propriétaire) : tests, jamais comptés
  const { data: internalUsers } = await db.from("users").select("id").eq("is_internal", true);
  const internalIds = (internalUsers ?? []).map((u) => u.id);
  const { data: internalMembers } = internalIds.length ? await db.from("company_members").select("company_id").in("user_id", internalIds) : { data: [] as { company_id: string }[] };
  const internal = new Set((internalMembers ?? []).map((m) => m.company_id));
  const rows = (items ?? []).filter((r) => !internal.has(r.company_id)).map((r) => ({ ...r, company: Array.isArray(r.companies) ? r.companies[0] : r.companies }));
  const count = (stages: string[]) => rows.filter((r) => stages.includes(r.stage)).length;
  const decided = count(["INTERESTED", "RESPONSE_PREPARING", "RESPONSE_SENT", "DISCUSSION", "NEGOTIATION", "WON", "LOST"]);
  const sent = count(["RESPONSE_SENT", "DISCUSSION", "NEGOTIATION", "WON", "LOST"]);
  const won = count(["WON"]);
  const companies = new Set(rows.map((r) => r.company_id)).size;
  const new7 = rows.filter((r) => r.created_at >= since7).length;
  // Consultées : fiches de candidature ouvertes (« En savoir plus »), sans rien enregistrer — 30 derniers jours
  const { data: views } = await db.from("analytics_events").select("user_id, properties, created_at").eq("event_name", "view_application").gte("created_at", since30).limit(5000);
  const viewed = new Set(
    (views ?? [])
      .filter((v) => v.user_id && !internalIds.includes(v.user_id))
      .map((v) => `${v.user_id}:${(v.properties as { opportunity_id?: string } | null)?.opportunity_id ?? ""}`),
  );
  const opened = rows.filter((r) => ["RESPONSE_PREPARING", "RESPONSE_SENT", "DISCUSSION", "NEGOTIATION", "WON", "LOST"].includes(r.stage));
  const working = rows.filter((r) => r.work_started_at);
  const idle = opened.filter((r) => !r.work_started_at);

  const realPrompts = (prompts ?? []).filter((p) => !internalIds.includes(p.user_id));
  const withdrawn = realPrompts.filter((p) => p.answer === "NOT_FOR_ME" && p.reason === "Retirée de mes candidatures").length;
  const answers = Object.entries(
    realPrompts.reduce<Record<string, number>>((acc, p) => {
      if (p.reason !== "Retirée de mes candidatures") acc[p.answer] = (acc[p.answer] ?? 0) + 1;
      return acc;
    }, {}),
  ).sort((a, b) => b[1] - a[1]);

  // Noms des entreprises et des offres pour les tableaux
  const companyIds = [...new Set([...(journal ?? []), ...(questions ?? [])].map((j) => j.company_id))];
  const viewOpp = (v: { properties: unknown }) => (v.properties as { opportunity_id?: string } | null)?.opportunity_id ?? "";
  const oppIds = [...new Set([...(journal ?? []).map((j) => j.opportunity_id), ...(questions ?? []).map((q) => q.opportunity_id), ...rows.slice(0, 300).map((r) => r.opportunity_id), ...(views ?? []).slice(0, 300).map(viewOpp)].filter(Boolean))];
  const userIds = [
    ...new Set([...(journal ?? []).map((j) => j.user_id), ...(questions ?? []).map((q) => q.user_id), ...(views ?? []).map((v) => v.user_id), ...rows.map((r) => r.updated_by)].filter((x): x is string => Boolean(x))),
  ].slice(0, 300);
  const [{ data: cos }, { data: opps }, { data: users }] = await Promise.all([
    companyIds.length ? db.from("companies").select("id, name, is_demo").in("id", companyIds) : Promise.resolve({ data: [] as { id: string; name: string; is_demo: boolean }[] }),
    oppIds.length ? db.from("opportunities").select("id, title, response_deadline").in("id", oppIds) : Promise.resolve({ data: [] as { id: string; title: string; response_deadline: string | null }[] }),
    userIds.length ? db.from("users").select("id, full_name, email").in("id", userIds) : Promise.resolve({ data: [] as { id: string; full_name: string; email: string }[] }),
  ]);
  const co = new Map((cos ?? []).map((c) => [c.id, c]));
  const opp = new Map((opps ?? []).map((o) => [o.id, o.title]));
  const deadlineOf = new Map((opps ?? []).map((o) => [o.id, o.response_deadline]));
  const userName = new Map((users ?? []).map((u) => [u.id, u.full_name || u.email]));
  const real = <T extends { company_id: string }>(list: T[]) => list.filter((x) => co.get(x.company_id) && !co.get(x.company_id)!.is_demo && !internal.has(x.company_id));
  const activity = real(journal ?? []);

  const asked = real(questions ?? []);
  // Par période : 24 h, 48 h, 7 jours, 30 jours (mêmes définitions que le parcours ci-dessous)
  const realViews = (views ?? []).filter((v) => v.user_id && !internalIds.includes(v.user_id));
  const PERIODS = [
    { key: "24h", label: "24 h", long: "les dernières 24 heures", since: new Date(now - DAY).toISOString() },
    { key: "48h", label: "48 h", long: "les dernières 48 heures", since: new Date(now - 2 * DAY).toISOString() },
    { key: "72h", label: "72 h", long: "les dernières 72 heures", since: new Date(now - 3 * DAY).toISOString() },
    { key: "7j", label: "7 jours", long: "les 7 derniers jours", since: since7 },
    { key: "30j", label: "30 jours", long: "les 30 derniers jours", since: since30 },
  ];
  const OPENED = ["RESPONSE_PREPARING", "RESPONSE_SENT", "DISCUSSION", "NEGOTIATION", "WON", "LOST"];
  const SENT_STAGES = ["RESPONSE_SENT", "DISCUSSION", "NEGOTIATION", "WON", "LOST"];
  // Par offre : combien d'entreprises membres s'y intéressent, préparent ou ont déposé (et concurrence officielle si publiée)
  const byOffer = [
    ...rows
      .reduce((m, r) => {
        const e = m.get(r.opportunity_id) ?? { id: r.opportunity_id, interested: 0, preparing: 0, sent: 0, names: [] as string[], offers: null as string | null };
        if (SENT_STAGES.includes(r.stage)) e.sent++;
        else if (r.stage === "RESPONSE_PREPARING") e.preparing++;
        else e.interested++;
        if (r.company?.name && !e.names.includes(r.company.name)) e.names.push(r.company.name);
        e.offers ??= offersLabel((r.award as { offers?: number[] } | null)?.offers);
        m.set(r.opportunity_id, e);
        return m;
      }, new Map<string, { id: string; interested: number; preparing: number; sent: number; names: string[]; offers: string | null }>())
      .values(),
  ].sort((a, b) => b.sent - a.sent || b.names.length - a.names.length || b.preparing - a.preparing);
  // Date réelle de « Oui, je prépare » et de « Plus tard » (journal), sinon la création de la ligne
  const pk = (c: string, o: string) => `${c}:${o}`;
  const firstAt = (kind: string, test: (b: string) => boolean) => {
    const m = new Map<string, string>();
    for (const j of journal ?? []) if (j.kind === kind && test(j.body)) { const k = pk(j.company_id, j.opportunity_id); if (!m.has(k) || j.created_at < m.get(k)!) m.set(k, j.created_at); }
    return m;
  };
  const startedAt = firstAt("START", () => true);
  const keptAt = firstAt("NOTE", (b) => b.startsWith("Offre gardée"));
  const docsMade = (activity ?? []).filter((j) => j.kind === "STEP" && j.body.startsWith("Document préparé"));
  const { data: ctaRows } = await db.from("analytics_events").select("user_id, properties, created_at").eq("event_name", "cta_click").gte("created_at", since30).limit(5000);
  const videoPlays = (ctaRows ?? []).filter((e) => (e.properties as { cta?: string } | null)?.cta === "deposit_video_play" && !(e.user_id && internalIds.includes(e.user_id)));
  const periodStats = PERIODS.map(({ key, label, long, since }) => {
    const created = rows.filter((r) => r.created_at >= since);
    return {
      key,
      label,
      long,
      since,
      values: [
        new Set(realViews.filter((v) => v.created_at >= since).map((v) => `${v.user_id}:${(v.properties as { opportunity_id?: string } | null)?.opportunity_id ?? ""}`)).size,
        // « Plus tard » cliqué sur la période (même si le dossier a été ouvert ensuite)
        rows.filter((r) => (keptAt.get(pk(r.company_id, r.opportunity_id)) ?? (r.stage === "INTERESTED" ? r.created_at : "")) >= since).length,
        rows.filter((r) => OPENED.includes(r.stage) && (startedAt.get(pk(r.company_id, r.opportunity_id)) ?? r.created_at) >= since).length,
        rows.filter((r) => r.work_started_at && r.work_started_at >= since).length,
        rows.filter((r) => SENT_STAGES.includes(r.stage) && (r.submitted_at ?? r.updated_at) >= since.slice(0, 10)).length,
        rows.filter((r) => r.stage === "WON" && r.updated_at >= since).length,
        asked.filter((q) => q.created_at >= since).length,
        new Set([...created.map((r) => r.company_id)]).size,
        docsMade.filter((d) => d.created_at >= since).length,
        videoPlays.filter((v) => v.created_at >= since).length,
      ],
    };
  });
  const period = periodStats.find((p) => p.key === (typeof sp.periode === "string" ? sp.periode : "7j")) ?? periodStats.find((p) => p.key === "7j")!;
  // Qui a fait quoi sur la période : une ligne par action, regroupées par personne
  type Act = { at: string; what: string; offer: string | null; tone: "view" | "keep" | "open" | "work" | "sent" | "ask" };
  const KIND_TEXT: Record<string, { what: string; tone: Act["tone"] }> = {
    START: { what: "a commencé sa candidature", tone: "open" },
    STEP: { what: "a franchi une étape", tone: "work" },
    SENT: { what: "a déposé sa réponse", tone: "sent" },
    WON: { what: "a gagné le marché", tone: "sent" },
    LOST: { what: "n'a pas été retenu", tone: "sent" },
    NOTE: { what: "a ajouté une note au journal", tone: "work" },
  };
  const acts = new Map<string, Act[]>();
  const push = (uid: string | null | undefined, a: Act) => {
    if (!uid || internalIds.includes(uid)) return;
    acts.set(uid, [...(acts.get(uid) ?? []), a]);
  };
  for (const v of realViews.filter((v) => v.created_at >= period.since)) push(v.user_id, { at: v.created_at, what: "a consulté", offer: opp.get(viewOpp(v)) ?? null, tone: "view" });
  for (const r of rows.filter((r) => r.created_at >= period.since && r.stage === "INTERESTED")) push(r.updated_by, { at: r.created_at, what: "a gardé pour plus tard", offer: opp.get(r.opportunity_id) ?? null, tone: "keep" });
  for (const j of activity.filter((j) => j.created_at >= period.since)) {
    const k = KIND_TEXT[j.kind] ?? { what: j.kind, tone: "work" as const };
    const what = j.kind === "STEP" && j.body.startsWith("Document préparé : ") ? `a préparé « ${j.body.slice(19)} »` : j.kind === "STEP" ? j.body.replace(/^Étape faite : /, "a fait l'étape « ").replace(/\.$/, "") + (j.kind === "STEP" ? " »" : "") : j.kind === "NOTE" && j.body.startsWith("Offre gardée") ? "a gardé pour plus tard" : k.what;
    push(j.user_id, { at: j.created_at, what, offer: opp.get(j.opportunity_id) ?? null, tone: j.kind === "NOTE" && j.body.startsWith("Offre gardée") ? "keep" : k.tone });
  }
  for (const q of asked.filter((q) => q.created_at >= period.since)) push(q.user_id, { at: q.created_at, what: `a demandé à l'assistant : « ${q.question.length > 90 ? `${q.question.slice(0, 87)}…` : q.question} »`, offer: opp.get(q.opportunity_id) ?? null, tone: "ask" });
  const who = [...acts.entries()]
    .map(([uid, list]) => {
      // Actions identiques à la suite (ex. 5 consultations de la même offre) regroupées : « ×5 »
      const sorted = list.sort((a, b) => b.at.localeCompare(a.at));
      const merged: (Act & { times: number })[] = [];
      for (const a of sorted) {
        const last = merged[merged.length - 1];
        if (last && last.what === a.what && last.offer === a.offer) last.times++;
        else merged.push({ ...a, times: 1 });
      }
      return { uid, name: userName.get(uid) ?? "Membre", total: sorted.length, list: merged };
    })
    .sort((a, b) => b.list[0].at.localeCompare(a.list[0].at));
  const TONE: Record<Act["tone"], string> = {
    view: "bg-sky-100 text-sky-800",
    keep: "bg-teal-50 text-teal-800",
    open: "bg-teal-100 text-teal-900",
    work: "bg-emerald-50 text-emerald-800",
    sent: "bg-violet-100 text-violet-800",
    ask: "bg-slate-100 text-slate-700",
  };
  const TILES = [
    { index: 0, label: "offre(s) consultée(s)", one: "offre consultée", many: "offres consultées", icon: Eye, color: "text-sky-300" },
    { index: 1, label: "gardée(s)", one: "gardée pour plus tard", many: "gardées pour plus tard", icon: Bookmark, color: "text-teal-200" },
    { index: 2, label: "dossier(s) ouvert(s)", one: "dossier ouvert (« Oui, je prépare »)", many: "dossiers ouverts (« Oui, je prépare »)", icon: FolderOpen, color: "text-teal-200" },
    { index: 3, label: "travail commencé", one: "avec travail réellement commencé", many: "avec travail réellement commencé", icon: Hammer, color: "text-teal-300" },
    { index: 4, label: "réponse(s) déposée(s)", one: "réponse déposée", many: "réponses déposées", icon: Send, color: "text-violet-300" },
    { index: 5, label: "marché(s) gagné(s)", one: "marché gagné", many: "marchés gagnés", icon: Trophy, color: "text-emerald-300" },
  ];
  const pl = (n: number, one: string, many: string) => `${n} ${n > 1 ? many : one}`;
  const [v0, v1, v2, v3, v4, v5] = period.values;
  const summary =
    v0 + v1 + v2 + v3 + v4 + v5 === 0
      ? "Aucune activité sur les candidatures pour l'instant sur cette période."
      : `${pl(v0, "offre consultée", "offres consultées")}, ${pl(v1, "gardée", "gardées")} pour plus tard, ${pl(v2, "dossier ouvert", "dossiers ouverts")} dont ${pl(v3, "avec un vrai travail commencé", "avec un vrai travail commencé")}, ${pl(v4, "réponse déposée", "réponses déposées")} et ${pl(v5, "marché gagné", "marchés gagnés")}.`;

  // Suivi par inscrit : chaque membre des entreprises qui ont des candidatures ou ont posé une question
  const memberCompanies = [...new Set([...rows.map((r) => r.company_id), ...asked.map((q) => q.company_id)])];
  const { data: members } = memberCompanies.length
    ? await db.from("company_members").select("user_id, company_id").in("company_id", memberCompanies)
    : { data: [] as { user_id: string; company_id: string }[] };
  const memberIds = [...new Set((members ?? []).map((m) => m.user_id))];
  const { data: people } = memberIds.length
    ? await db.from("users").select("id, full_name, email, created_at, last_seen_at, is_demo, is_internal").in("id", memberIds)
    : { data: [] as { id: string; full_name: string; email: string; created_at: string; last_seen_at: string | null; is_demo: boolean; is_internal: boolean }[] };
  const companyName = new Map(rows.map((r) => [r.company_id, r.company?.name ?? ""]));
  // Détail des dossiers ouverts : nombre de pièces demandées (fiche synthèse) et notes du journal
  const openedOpps = [...new Set(rows.filter((r) => r.work_started_at || OPENED.includes(r.stage)).map((r) => r.opportunity_id))].slice(0, 300);
  const [{ data: briefRows }, { data: noteRows }] = await Promise.all([
    openedOpps.length ? db.from("tender_briefs").select("opportunity_id, content").in("opportunity_id", openedOpps) : Promise.resolve({ data: [] as { opportunity_id: string; content: unknown }[] }),
    memberCompanies.length
      ? db.from("application_journal").select("company_id, opportunity_id").eq("kind", "NOTE").in("company_id", memberCompanies).limit(3000)
      : Promise.resolve({ data: [] as { company_id: string; opportunity_id: string }[] }),
  ]);
  const docsTotal = new Map((briefRows ?? []).map((b) => [b.opportunity_id, ((b.content as { documents?: unknown[] } | null)?.documents ?? []).length]));
  const pairKey = (companyId: string, oppId: string) => `${companyId}:${oppId}`;
  const notesOf = new Map<string, number>();
  for (const n of noteRows ?? []) notesOf.set(pairKey(n.company_id, n.opportunity_id), (notesOf.get(pairKey(n.company_id, n.opportunity_id)) ?? 0) + 1);
  const questionsOf = new Map<string, number>();
  for (const q of asked) questionsOf.set(pairKey(q.company_id, q.opportunity_id), (questionsOf.get(pairKey(q.company_id, q.opportunity_id)) ?? 0) + 1);
  const perUser = (people ?? [])
    .filter((u) => !u.is_demo && !u.is_internal)
    .map((u) => {
      const cids = (members ?? []).filter((m) => m.user_id === u.id).map((m) => m.company_id);
      const mine = rows.filter((r) => cids.includes(r.company_id));
      const by = (stages: string[]) => mine.filter((r) => stages.includes(r.stage)).length;
      const qs = asked.filter((q) => q.user_id === u.id);
      const acts = activity.filter((a) => a.user_id === u.id);
      const last = [...mine.filter((r) => r.updated_by === u.id).map((r) => r.updated_at), ...qs.map((q) => q.created_at), ...acts.map((a) => a.created_at)].sort().pop() ?? null;
      return {
        id: u.id,
        name: u.full_name || u.email,
        email: u.email,
        company: cids.map((c) => companyName.get(c) || co.get(c)?.name).filter(Boolean).join(", "),
        signup: u.created_at,
        seen: u.last_seen_at,
        total: mine.length,
        study: by(["QUALIFIED"]),
        kept: by(["INTERESTED"]),
        preparing: by(["RESPONSE_PREPARING"]),
        working: mine.filter((r) => r.work_started_at).length,
        // Dossier le plus avancé : nombre d'étapes du guide franchies (sur 6)
        bestSteps: Math.max(0, ...mine.filter((r) => r.work_started_at).map((r) => (r.guide_done ?? []).length)),
        sent: by(["RESPONSE_SENT", "DISCUSSION", "NEGOTIATION"]),
        won: by(["WON"]),
        lost: by(["LOST"]),
        questions: qs.length,
        actions: acts.length,
        last,
        offers: mine.slice(0, 20),
      };
    })
    .filter((u) => u.total || u.questions)
    .sort((a, b) => (b.last ?? b.signup).localeCompare(a.last ?? a.signup));

  // 14 derniers jours (heure de Paris) : nouvelles candidatures et questions
  const dayKey = (iso: string) => new Date(iso).toLocaleDateString("fr-CA", { timeZone: "Europe/Paris" });
  const days = Array.from({ length: 14 }, (_, i) => dayKey(new Date(now - (13 - i) * DAY).toISOString()));
  const perDay = days.map((d) => ({ d, apps: rows.filter((r) => dayKey(r.created_at) === d).length, steps: activity.filter((a) => dayKey(a.created_at) === d).length }));
  const maxDay = Math.max(1, ...perDay.map((x) => x.apps + x.steps));

  // Consultées : toute offre gardée ou ouverte a d'abord été consultée ; les ouvertures de fiche ne sont
  // mesurées que depuis peu, d'où l'union (sinon « 400 % des consultées »)
  const viewerIds = [...new Set(realViews.map((v) => v.user_id as string))];
  const { data: viewerMembers } = viewerIds.length ? await db.from("company_members").select("user_id, company_id").in("user_id", viewerIds) : { data: [] as { user_id: string; company_id: string }[] };
  const consulted = new Set(rows.map((r) => `${r.company_id}:${r.opportunity_id}`));
  for (const v of realViews) {
    const cs = (viewerMembers ?? []).filter((m) => m.user_id === v.user_id).map((m) => m.company_id);
    for (const c of cs.length ? cs : [`u-${v.user_id}`]) consulted.add(`${c}:${viewOpp(v)}`);
  }
  const funnel = [
    { label: "Consultées (« En savoir plus »)", value: consulted.size },
    { label: "Gardées ou dossiers ouverts", value: decided },
    { label: "Dossiers ouverts (« Oui, je prépare »)", value: opened.length },
    { label: "Travail réellement commencé", value: working.length },
    { label: "Réponses déposées", value: sent },
    { label: "Marchés gagnés", value: won },
  ];
  const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)} %` : "—");

  // Questionnaire « Je postule » : chaque étape vue et chaque réponse (30 derniers jours, comptes de l'équipe exclus)
  const { data: gp } = await db
    .from("guided_progress")
    .select("user_id, company_id, opportunity_id, pos, total, label, action, created_at")
    .gte("created_at", since30)
    .order("created_at", { ascending: true })
    .limit(20000);
  type GRun = { key: string; user_id: string; company_id: string | null; opportunity_id: string; first: string; last: string; maxPos: number; total: number; lastPos: number; lastLabel: string; lastAction: string; days: Set<string>; yes: number; no: number; deposited: boolean; withdrawn: boolean; reachedAccount: boolean; reachedDeposit: boolean };
  const runs = new Map<string, GRun>();
  const gpReal = (gp ?? []).filter((x) => !internalIds.includes(x.user_id));
  // Activité jour par jour (7 derniers jours, heure de Paris) : ouvertures, réponses, pauses, dépôts
  const gDayKey = (iso: string) => new Intl.DateTimeFormat("fr-CA", { timeZone: "Europe/Paris" }).format(new Date(iso));
  const gDays = Array.from({ length: 7 }, (_, i) => gDayKey(new Date(now - i * DAY).toISOString()));
  const gDaily = gDays.map((d) => {
    const ev = gpReal.filter((e) => gDayKey(e.created_at) === d);
    return {
      d,
      people: new Set(ev.map((e) => e.user_id)).size,
      opened: new Set(ev.filter((e) => e.action === "view").map((e) => `${e.user_id}:${e.opportunity_id}`)).size,
      yes: ev.filter((e) => e.action === "yes").length,
      no: ev.filter((e) => e.action === "no").length,
      later: ev.filter((e) => e.action === "later").length,
      deposited: ev.filter((e) => e.action === "deposited").length,
    };
  });
  for (const e of gpReal.filter((x) => x.created_at >= period.since)) {
    const key = `${e.user_id}:${e.opportunity_id}`;
    const r = runs.get(key) ?? { key, user_id: e.user_id, company_id: e.company_id, opportunity_id: e.opportunity_id, first: e.created_at, last: e.created_at, maxPos: 0, total: e.total, lastPos: 0, lastLabel: e.label, lastAction: e.action, days: new Set<string>(), yes: 0, no: 0, deposited: false, withdrawn: false, reachedAccount: false, reachedDeposit: false };
    r.last = e.created_at;
    r.total = e.total;
    r.maxPos = Math.max(r.maxPos, e.pos);
    r.lastPos = e.pos;
    if (e.action !== "away") r.lastLabel = e.label;
    r.lastAction = e.action;
    r.days.add(e.created_at.slice(0, 10));
    if (e.action === "yes") r.yes++;
    if (e.action === "no") r.no++;
    if (e.action === "deposited") r.deposited = true;
    if (e.action === "withdraw") r.withdrawn = true;
    if (e.label.startsWith("Compte")) r.reachedAccount = true;
    if (e.label.startsWith("Dépôt")) r.reachedDeposit = true;
    runs.set(key, r);
  }
  const guided = [...runs.values()].sort((a, b) => (a.last < b.last ? 1 : -1));
  const gUserIds = [...new Set(guided.map((r) => r.user_id))];
  const gOppIds = [...new Set(guided.map((r) => r.opportunity_id))];
  const gCoIds = [...new Set(guided.map((r) => r.company_id).filter(Boolean) as string[])];
  const [{ data: gUsers }, { data: gOpps }, { data: gCos }] = await Promise.all([
    gUserIds.length ? db.from("users").select("id, full_name, email").in("id", gUserIds) : Promise.resolve({ data: [] as { id: string; full_name: string | null; email: string }[] }),
    gOppIds.length ? db.from("opportunities").select("id, title").in("id", gOppIds) : Promise.resolve({ data: [] as { id: string; title: string }[] }),
    gCoIds.length ? db.from("companies").select("id, name").in("id", gCoIds) : Promise.resolve({ data: [] as { id: string; name: string }[] }),
  ]);
  const gUser = new Map((gUsers ?? []).map((u) => [u.id, u.full_name || u.email]));
  const gOpp = new Map((gOpps ?? []).map((o) => [o.id, o.title]));
  const gCo = new Map((gCos ?? []).map((c) => [c.id, c.name]));
  const idleDays = (r: GRun) => Math.floor((now - new Date(r.last).getTime()) / DAY);
  const gStatus = (r: GRun) =>
    r.deposited ? { t: "Dossier déposé", c: "bg-teal-50 text-teal-800" }
    : r.withdrawn ? { t: "Ne l'intéresse plus", c: "bg-slate-100 text-slate-600" }
    : idleDays(r) < 1 ? { t: "Actif aujourd'hui", c: "bg-blue-50 text-blue-800" }
    : { t: `Arrêté depuis ${idleDays(r)} j`, c: "bg-red-50 text-red-700" };
  const gFunnel = [
    { label: "Questionnaire ouvert", value: guided.length },
    { label: "Au moins une réponse", value: guided.filter((r) => r.yes + r.no > 0).length },
    { label: "Toutes les pièces passées", value: guided.filter((r) => r.reachedAccount || r.reachedDeposit).length },
    { label: "Arrivés à l'étape du dépôt", value: guided.filter((r) => r.reachedDeposit).length },
    { label: "Dossier déposé", value: guided.filter((r) => r.deposited).length },
  ];
  const stuck = new Map<string, number>();
  for (const r of guided.filter((x) => !x.deposited && !x.withdrawn && idleDays(x) >= 1)) stuck.set(r.lastLabel, (stuck.get(r.lastLabel) ?? 0) + 1);
  const stuckList = [...stuck.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8);
  const cameBack = guided.filter((r) => r.days.size > 1).length;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Candidatures</h1>
        <p className="mt-1 text-slate-600">
          Trois niveaux bien distincts : consultée (rien n&apos;est enregistré), gardée pour plus tard, dossier ouvert (« Oui, je prépare ») puis travail réellement commencé (première action concrète), jusqu&apos;au dépôt et au résultat.
          Entreprises de démonstration exclues.
        </p>
      </div>

      {/* En bref : la période choisie, en une phrase et six grandes cartes */}
      <section className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-navy to-navy-900 p-6 text-white shadow-xl sm:p-8" data-testid="periods">
        <div aria-hidden className="pointer-events-none absolute -top-24 -right-16 size-72 animate-aurora rounded-full bg-teal/25 blur-3xl" />
        <div className="relative flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-xs font-bold tracking-wide text-teal-200 uppercase">En bref</p>
            <h2 className="mt-1 font-heading text-2xl font-extrabold text-white">Sur {period.long}</h2>
          </div>
          <nav aria-label="Période" className="inline-flex rounded-2xl bg-white/10 p-1 ring-1 ring-white/15">
            {periodStats.map((p) => (
              <Link
                key={p.key}
                href={`/admin/candidatures?periode=${p.key}`}
                aria-current={p.key === period.key ? "page" : undefined}
                className={cn("rounded-xl px-3.5 py-2 text-sm font-semibold transition", p.key === period.key ? "bg-white text-navy shadow" : "text-white/75 hover:bg-white/10 hover:text-white")}
              >
                {p.label}
              </Link>
            ))}
          </nav>
        </div>
        <p className="relative mt-4 max-w-3xl text-lg leading-relaxed text-white/85">{summary}</p>
        <ol className="relative mt-6 grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-6">
          {TILES.map((t, i) => {
            const v = period.values[t.index];
            const prev = i > 0 ? period.values[TILES[i - 1].index] : null;
            return (
              <li key={t.label} className="rounded-2xl bg-white/[0.07] p-4 ring-1 ring-white/10">
                <t.icon className={cn("size-5", t.color)} aria-hidden />
                <p className="mt-3 font-heading text-4xl font-extrabold tabular-nums">{v}</p>
                <p className="mt-1 text-sm leading-snug text-white/80">{v > 1 ? t.many : t.one}</p>
                {prev !== null && prev > 0 && <p className="mt-2 text-xs font-semibold text-teal-200">{Math.round((v / prev) * 100)} % de l&apos;étape avant</p>}
              </li>
            );
          })}
        </ol>
        <p className="relative mt-4 text-sm text-white/60">
          <MessageCircleQuestion className="mr-1 inline size-4 align-[-3px]" aria-hidden />
          {pl(period.values[6], "question posée", "questions posées")} à l&apos;assistant · {pl(period.values[7], "entreprise active", "entreprises actives")} · {pl(period.values[8], "document préparé", "documents préparés")} (DC1, DC2, acte d&apos;engagement, devis, mémoire) · {pl(period.values[9], "lecture", "lectures")} de la vidéo « Comment déposer » · vos comptes de test ne sont jamais comptés.
        </p>
      </section>

      {/* Questionnaire « Je postule » : qui en est où, et où les gens s'arrêtent */}
      <section className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6" data-testid="guided-tracking">
        <h2 className="font-heading text-xl font-bold text-navy">Questionnaire « Je postule » · {period.long}</h2>
        <p className="mt-1 text-xs text-slate-500">Période : choisissez 24 h, 48 h, 72 h, 7 jours ou 30 jours en haut de la page.</p>
        <p className="mt-1 text-sm text-slate-600">
          Chaque candidature ouverte dans le questionnaire : jusqu&apos;où la personne est allée, où elle s&apos;est arrêtée la dernière fois et si elle est revenue. Comptes de l&apos;équipe exclus. Suivi enregistré depuis le 10 décembre.
        </p>
        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-5">
          {gFunnel.map((f, i) => (
            <div key={f.label} className="rounded-2xl border border-slate-200 p-3">
              <p className="text-xs text-slate-500">{f.label}</p>
              <p className="mt-1 text-2xl font-bold text-navy">{f.value}</p>
              {i > 0 && <p className="text-xs text-slate-500">{pct(f.value, gFunnel[0].value)} des ouvertures</p>}
            </div>
          ))}
        </div>
        <p className="mt-3 text-sm text-slate-700">
          <strong>{cameBack}</strong> candidature{cameBack > 1 ? "s" : ""} reprise{cameBack > 1 ? "s" : ""} un autre jour (la personne est revenue continuer).
        </p>
        <div className="mt-4 overflow-x-auto" data-testid="guided-daily">
          <h3 className="font-semibold text-navy">Jour par jour (7 derniers jours)</h3>
          <table className="mt-2 w-full min-w-[560px] text-left text-sm">
            <thead className="text-xs text-slate-500">
              <tr>
                <th className="py-1.5 pr-3">Jour</th>
                <th className="py-1.5 pr-3">Personnes</th>
                <th className="py-1.5 pr-3">Candidatures ouvertes</th>
                <th className="py-1.5 pr-3">« Oui »</th>
                <th className="py-1.5 pr-3">« Non »</th>
                <th className="py-1.5 pr-3">« Plus tard »</th>
                <th className="py-1.5 pr-3">Dossiers déposés</th>
              </tr>
            </thead>
            <tbody>
              {gDaily.map((r, i) => (
                <tr key={r.d} className="border-t border-slate-100">
                  <td className="py-1.5 pr-3 font-semibold text-navy">{i === 0 ? "Aujourd'hui" : i === 1 ? "Hier" : new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }).format(new Date(`${r.d}T12:00:00Z`))}</td>
                  <td className="py-1.5 pr-3">{r.people}</td>
                  <td className="py-1.5 pr-3">{r.opened}</td>
                  <td className="py-1.5 pr-3">{r.yes}</td>
                  <td className="py-1.5 pr-3">{r.no}</td>
                  <td className="py-1.5 pr-3">{r.later}</td>
                  <td className="py-1.5 pr-3 font-semibold text-teal-700">{r.deposited}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {stuckList.length > 0 && (
          <div className="mt-4">
            <h3 className="font-semibold text-navy">Où les gens s&apos;arrêtent (sans activité depuis au moins 1 jour)</h3>
            <ul className="mt-2 space-y-1 text-sm">
              {stuckList.map(([label, n]) => (
                <li key={label} className="flex justify-between gap-3 rounded-lg bg-slate-50 px-3 py-1.5">
                  <span className="text-slate-800">{label}</span>
                  <span className="font-semibold text-red-700">{n}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
        {guided.length === 0 ? (
          <p className="mt-4 rounded-xl bg-slate-50 p-4 text-sm text-slate-600">Aucune candidature ouverte dans le questionnaire pour l&apos;instant.</p>
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[760px] text-left text-sm">
              <thead className="text-xs text-slate-500">
                <tr>
                  <th className="py-2 pr-3">Client</th>
                  <th className="py-2 pr-3">Offre</th>
                  <th className="py-2 pr-3">Étape atteinte</th>
                  <th className="py-2 pr-3">Dernier arrêt</th>
                  <th className="py-2 pr-3">Oui / Non</th>
                  <th className="py-2 pr-3">Jours d&apos;activité</th>
                  <th className="py-2 pr-3">État</th>
                </tr>
              </thead>
              <tbody>
                {guided.slice(0, 100).map((r) => {
                  const st = gStatus(r);
                  return (
                    <tr key={r.key} className="border-t border-slate-100 align-top">
                      <td className="py-2 pr-3">
                        <p className="font-semibold text-navy">{(r.company_id && gCo.get(r.company_id)) || "—"}</p>
                        <p className="text-xs text-slate-500">{gUser.get(r.user_id) ?? ""}</p>
                      </td>
                      <td className="py-2 pr-3 text-slate-700">{(gOpp.get(r.opportunity_id) ?? "").slice(0, 70)}</td>
                      <td className="py-2 pr-3 whitespace-nowrap">
                        <span className="font-semibold">{r.maxPos + 1}</span> sur {r.total}
                        <div className="mt-1 h-1.5 w-24 rounded-full bg-slate-100"><div className="h-1.5 rounded-full bg-teal" style={{ width: `${Math.round(((r.maxPos + 1) / r.total) * 100)}%` }} /></div>
                      </td>
                      <td className="py-2 pr-3">
                        <p className="text-slate-800">{r.lastPos + 1}. {r.lastLabel}</p>
                        <p className="text-xs text-slate-500">{formatDateTime(r.last)}</p>
                      </td>
                      <td className="py-2 pr-3 whitespace-nowrap">{r.yes} / {r.no}</td>
                      <td className="py-2 pr-3">{r.days.size}{r.days.size > 1 ? " (revenu)" : ""}</td>
                      <td className="py-2 pr-3"><span className={cn("rounded-full px-2 py-0.5 text-xs font-semibold", st.c)}>{st.t}</span></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6" data-testid="who">
        <h2 className="font-heading text-xl font-bold text-navy">Qui a fait quoi · {period.label}</h2>
        <p className="mt-1 text-sm text-slate-600">Chaque inscrit, avec ses actions dans l&apos;ordre (la plus récente en haut).</p>
        {who.length === 0 ? (
          <p className="mt-4 rounded-2xl bg-slate-50 p-4 text-slate-600">Personne n&apos;a encore utilisé les candidatures sur cette période.</p>
        ) : (
          <ul className="mt-4 grid gap-3 lg:grid-cols-2">
            {who.slice(0, 30).map((u) => (
              <li key={u.uid}>
                <details className="group rounded-2xl bg-slate-50 p-4 ring-1 ring-slate-200 open:bg-white open:shadow-sm" open={who.length <= 4}>
                  <summary className="flex cursor-pointer list-none items-center gap-3">
                    <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-teal to-electric text-sm font-bold text-navy" aria-hidden>
                      {u.name.split(/[\s@.]+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("")}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-semibold text-navy">{u.name}</span>
                      <span className="block text-xs text-slate-500">
                        {u.total} action{u.total > 1 ? "s" : ""} · dernière le {formatDateTime(u.list[0].at)}
                      </span>
                    </span>
                    <span className="text-xs font-semibold text-teal-700 group-open:hidden">Voir</span>
                  </summary>
                  <ol className="mt-3 space-y-2 border-l-2 border-slate-200 pl-4">
                    {u.list.slice(0, 15).map((a, k) => (
                      <li key={k} className="text-sm">
                        <span className="text-xs text-slate-400">{formatDateTime(a.at)}</span>
                        <p className="text-slate-700">
                          <span className={cn("mr-1.5 rounded-full px-2 py-0.5 text-xs font-semibold", TONE[a.tone])}>
                            {a.what}
                            {a.times > 1 ? ` ×${a.times}` : ""}
                          </span>
                          {a.offer && <span className="font-medium text-navy">{a.offer}</span>}
                        </p>
                      </li>
                    ))}
                  </ol>
                </details>
              </li>
            ))}
          </ul>
        )}
      </section>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <DashboardCard label="Candidatures suivies" value={rows.length} hint={`${new7} nouvelle(s) sur 7 jours · ${companies} entreprise(s)`} />
                <DashboardCard label="Gardées pour plus tard" value={count(["INTERESTED"])} hint="Rappel e-mail 7 j puis 2 j avant la date limite" />
        <DashboardCard label="Dossiers ouverts" value={opened.length} hint={`« Oui, je prépare » · ${idle.length} sans action pour l'instant`} />
        <DashboardCard label="Travail commencé" value={working.length} hint="Étape, pièce, mémoire, note ou dépôt" />
        <DashboardCard label="Consultées (30 j)" value={viewed.size} hint="Fiches ouvertes sans rien enregistrer ou avant de décider" />
        <DashboardCard label="Réponses déposées" value={sent} hint={`${count(["RESPONSE_SENT", "DISCUSSION", "NEGOTIATION"])} en attente du résultat`} />
        <DashboardCard label="Gagnées / non retenues" value={`${won} / ${count(["LOST"])}`} hint={`Taux de réussite : ${pct(won, won + count(["LOST"]))}`} />
        <DashboardCard label="Retirées (30 j)" value={withdrawn} hint="« Ne m'intéresse plus »" />
        <DashboardCard label="Questions à l'assistant" value={asked.filter((q) => q.created_at >= since30).length} hint={`${asked.filter((q) => q.created_at >= since7).length} sur 7 jours`} />
      </div>

      <section className="overflow-x-auto rounded-2xl border border-slate-200 bg-white" data-testid="per-user">
        <table className="w-full min-w-[68rem] text-sm [&_th]:whitespace-nowrap">
          <caption className="px-3 pt-3 text-left">
            <span className="font-semibold text-navy">Par inscrit</span>
            <span className="ml-2 text-slate-500">({perUser.length}) · cliquez sur un nom pour voir ses offres</span>
          </caption>
          <thead className="bg-canvas text-left text-slate-600">
            <tr>
              <th scope="col" className="min-w-[20rem] px-3 py-2">Inscrit</th>
              <th scope="col" className="px-3 py-2 text-center">Offres</th>
              <th scope="col" className="px-3 py-2 text-center">À l&apos;étude</th>
              <th scope="col" className="px-3 py-2 text-center">Gardées</th>
              <th scope="col" className="px-3 py-2 text-center">Dossiers ouverts</th>
              <th scope="col" className="px-3 py-2 text-center">Travail commencé</th>
              <th scope="col" className="px-3 py-2 text-center">Déposées</th>
              <th scope="col" className="px-3 py-2 text-center">Gagnées / perdues</th>
              <th scope="col" className="px-3 py-2 text-center">Questions</th>
              <th scope="col" className="px-3 py-2">Dernière action</th>
            </tr>
          </thead>
          <tbody>
            {perUser.length === 0 ? (
              <tr>
                <td colSpan={10} className="px-3 py-4 text-slate-600">Aucun inscrit n&apos;a encore ouvert de candidature.</td>
              </tr>
            ) : (
              perUser.map((u) => (
                <tr key={u.id} className="border-t border-slate-100 align-top">
                  <td className="px-3 py-2">
                    <details>
                      <summary className="cursor-pointer list-none">
                        <span className="font-semibold text-navy hover:underline">{u.name}</span>
                        <span className="block text-xs text-slate-500">{u.email}</span>
                        <span className="block text-xs text-slate-500">
                          {u.company || "—"} · inscrit le {new Date(u.signup).toLocaleDateString("fr-FR")}
                        </span>
                      </summary>
                      <ul className="mt-2 space-y-2">
                        {u.offers.map((r) => {
                          const done = (r.guide_done ?? []).map(Number);
                          const next = STEP_SHORT.findIndex((_, i) => !done.includes(i));
                          const detailed = Boolean(r.work_started_at) || OPENED.includes(r.stage);
                          const dl = deadlineOf.get(r.opportunity_id);
                          const daysLeft = dl ? Math.ceil((new Date(dl).getTime() - now) / DAY) : null;
                          const docs = docsTotal.get(r.opportunity_id);
                          const draftLen = (r.draft ?? "").trim().length;
                          const notes = notesOf.get(pairKey(r.company_id, r.opportunity_id)) ?? 0;
                          const qs = questionsOf.get(pairKey(r.company_id, r.opportunity_id)) ?? 0;
                          return (
                            <li key={r.opportunity_id} className="text-xs" data-testid="offer-detail">
                              <div className="flex items-start gap-2">
                                <span className="rounded-full bg-teal-50 px-2 py-0.5 font-semibold whitespace-nowrap text-teal-800 ring-1 ring-teal/20">{STAGE_LABEL[r.stage] ?? r.stage}</span>
                                <Link href={`/opportunites/${r.opportunity_id}`} className="text-navy hover:underline">
                                  {opp.get(r.opportunity_id) ?? "Voir l'offre"}
                                </Link>
                              </div>
                              {detailed && (
                                <div className="mt-1.5 ml-1 space-y-1.5 rounded-xl bg-canvas p-2.5 ring-1 ring-slate-200">
                                  <p className="font-semibold text-navy">
                                    Étapes franchies : {done.length}/{STEP_SHORT.length}
                                    {next >= 0 && !SENT_STAGES.includes(r.stage) && <span className="font-normal text-slate-600"> · en cours : {STEP_SHORT[next]}</span>}
                                  </p>
                                  <div className="flex flex-wrap gap-1">
                                    {STEP_SHORT.map((label, i) => (
                                      <span
                                        key={label}
                                        className={cn(
                                          "rounded-full px-2 py-0.5 ring-1",
                                          done.includes(i) ? "bg-teal-50 font-semibold text-teal-800 ring-teal-200" : i === next && !SENT_STAGES.includes(r.stage) ? "bg-violet-50 font-semibold text-violet-800 ring-violet-200" : "bg-white text-slate-400 ring-slate-200",
                                        )}
                                      >
                                        {done.includes(i) ? "✓ " : ""}
                                        {label}
                                      </span>
                                    ))}
                                  </div>
                                  <p className="text-slate-600">
                                    Pièces cochées : {(r.docs_done ?? []).length}
                                    {docs ? `/${docs}` : ""} · Mémoire : {draftLen ? `${draftLen.toLocaleString("fr-FR")} caractères` : "pas commencé"} · Notes : {notes} · Questions à l&apos;assistant : {qs}
                                  </p>
                                  <p className="text-slate-500">
                                    {r.work_started_at ? `Travail commencé le ${formatDateTime(r.work_started_at)}` : "Dossier ouvert, aucune action encore"}
                                    {` · dernière modification le ${formatDateTime(r.updated_at)}`}
                                    {daysLeft !== null ? (daysLeft >= 0 ? ` · date limite dans ${daysLeft} jour${daysLeft > 1 ? "s" : ""}` : " · date limite passée") : ""}
                                  </p>
                                </div>
                              )}
                            </li>
                          );
                        })}
                      </ul>
                    </details>
                  </td>
                  <td className="px-3 py-2 text-center font-semibold text-navy tabular-nums">{u.total}</td>
                  <td className="px-3 py-2 text-center tabular-nums">{u.study || "—"}</td>
                  <td className="px-3 py-2 text-center tabular-nums">{u.kept || "—"}</td>
                  <td className="px-3 py-2 text-center tabular-nums">{u.preparing || "—"}</td>
                  <td className="px-3 py-2 text-center tabular-nums">
                    {u.working || "—"}
                    {u.working > 0 && <span className="block text-xs whitespace-nowrap text-slate-500">jusqu&apos;à l&apos;étape {u.bestSteps}/{STEP_SHORT.length}</span>}
                  </td>
                  <td className="px-3 py-2 text-center tabular-nums">{u.sent || "—"}</td>
                  <td className="px-3 py-2 text-center tabular-nums">{u.won || u.lost ? `${u.won} / ${u.lost}` : "—"}</td>
                  <td className="px-3 py-2 text-center tabular-nums">{u.questions || "—"}</td>
                  <td className="px-3 py-2 whitespace-nowrap text-slate-600">{u.last ? formatDateTime(u.last) : "—"}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </section>

      <section className="mb-6 overflow-x-auto rounded-2xl border border-slate-200 bg-white p-4" data-testid="admin-by-offer">
        <h2 className="font-semibold text-navy">Par offre : combien d&apos;entreprises membres</h2>
        <p className="mt-1 text-sm text-slate-600">
          Entreprises inscrites sur LinkProB2B qui gardent, préparent ou ont déposé une réponse à la même offre. La concurrence officielle (toutes entreprises confondues)
          apparaît quand l&apos;acheteur publie le résultat au BOAMP.
        </p>
        <table className="mt-3 w-full min-w-[40rem] text-sm">
          <thead>
            <tr className="border-b border-slate-200 text-left text-xs text-slate-500">
              <th className="px-3 py-2 font-medium">Offre</th>
              <th className="px-3 py-2 text-center font-medium">Intéressées</th>
              <th className="px-3 py-2 text-center font-medium">En préparation</th>
              <th className="px-3 py-2 text-center font-medium">Déposées</th>
              <th className="px-3 py-2 font-medium">Concurrence officielle</th>
            </tr>
          </thead>
          <tbody>
            {byOffer.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-3 py-4 text-center text-slate-500">
                  Aucune candidature pour l&apos;instant.
                </td>
              </tr>
            ) : (
              byOffer.slice(0, 40).map((o) => (
                <tr key={o.id} className="border-b border-slate-100 align-top last:border-0">
                  <td className="px-3 py-2">
                    <Link href={`/opportunites/${o.id}`} className="font-semibold text-navy hover:text-teal-700">
                      {opp.get(o.id) ?? "Offre"}
                    </Link>
                    <p className="text-xs text-slate-500">{o.names.join(", ")}</p>
                  </td>
                  <td className="px-3 py-2 text-center tabular-nums">{o.interested || "—"}</td>
                  <td className="px-3 py-2 text-center tabular-nums">{o.preparing || "—"}</td>
                  <td className="px-3 py-2 text-center font-semibold tabular-nums">{o.sent || "—"}</td>
                  <td className="px-3 py-2 text-slate-600">{o.offers ?? "Pas encore publiée"}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </section>

      <div className="grid gap-4 lg:grid-cols-2">
        <section className="rounded-2xl border border-slate-200 bg-white p-4">
          <h2 className="font-semibold text-navy">Taux de transformation des opportunités</h2>
          <p className="mt-1 text-sm text-slate-600">
            Sur {funnel[0].value} opportunité(s) consultée(s) : chaque ligne indique le nombre et la part des consultées
            {funnel[0].value > 0 && funnel[5].value > 0 ? ` · 1 marché gagné pour ${Math.round(funnel[0].value / funnel[5].value)} consultées` : ""}.
          </p>
          <ol className="mt-4 space-y-3">
            {funnel.map((f, i) => (
              <li key={f.label}>
                <div className="flex justify-between text-sm">
                  <span className="text-slate-700">{f.label}</span>
                  <span className="font-semibold text-navy tabular-nums">
                    {f.value}
                    {i > 0 && (
                      <span className="ml-2 text-xs font-normal text-slate-500">
                        {pct(f.value, funnel[0].value)} des consultées · {pct(f.value, funnel[i - 1].value)} de l&apos;étape précédente
                      </span>
                    )}
                  </span>
                </div>
                <div className="mt-1 h-2.5 overflow-hidden rounded-full bg-slate-100">
                  <div className="h-full rounded-full bg-gradient-to-r from-teal to-electric" style={{ width: `${funnel[0].value ? Math.max(2, Math.min(100, (f.value / funnel[0].value) * 100)) : 0}%` }} />
                </div>
              </li>
            ))}
          </ol>
        </section>

        <section className="rounded-2xl border border-slate-200 bg-white p-4">
          <h2 className="font-semibold text-navy">14 derniers jours</h2>
          <div className="mt-4 flex h-32 items-end gap-1.5" role="img" aria-label="Nouvelles candidatures et étapes par jour sur 14 jours">
            {perDay.map((x) => (
              <div key={x.d} className="flex h-full flex-1 flex-col justify-end" title={`${new Date(x.d).toLocaleDateString("fr-FR")} : ${x.apps} nouvelle(s) candidature(s), ${x.steps} action(s)`}>
                {x.steps > 0 && <div className={x.apps ? "rounded-t bg-violet/70" : "rounded-t bg-violet/70"} style={{ height: `${(x.steps / maxDay) * 100}%` }} />}
                {x.apps > 0 && <div className={x.steps ? "bg-teal" : "rounded-t bg-teal"} style={{ height: `${(x.apps / maxDay) * 100}%` }} />}
                {x.apps + x.steps === 0 && <div className="h-px bg-slate-200" />}
              </div>
            ))}
          </div>
          <div className="mt-1 flex justify-between text-xs text-slate-500">
            <span>{new Date(days[0]).toLocaleDateString("fr-FR")}</span>
            <span>{new Date(days[days.length - 1]).toLocaleDateString("fr-FR")}</span>
          </div>
          <div className="mt-2 flex flex-wrap gap-4 text-xs text-slate-600">
            <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-sm bg-teal" aria-hidden /> Nouvelles candidatures</span>
            <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-sm bg-violet/70" aria-hidden /> Étapes, notes et dépôts</span>
          </div>
          {answers.length > 0 && (
            <div className="mt-5 border-t border-slate-100 pt-4">
              <p className="text-sm font-semibold text-navy">Réponses à « Cet appel d&apos;offres vous intéresse ? » (30 j)</p>
              <ul className="mt-2 flex flex-wrap gap-2">
                {answers.map(([a, n]) => (
                  <li key={a} className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-700">
                    {ANSWER_LABEL[a] ?? a} : {n}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      </div>

      <section className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
        <table className="w-full min-w-[48rem] text-sm">
          <caption className="px-3 pt-3 text-left font-semibold text-navy">Dernières candidatures</caption>
          <thead className="bg-canvas text-left text-slate-600">
            <tr>
              <th scope="col" className="px-3 py-2">Mise à jour</th>
              <th scope="col" className="px-3 py-2">Entreprise</th>
              <th scope="col" className="px-3 py-2">Offre</th>
              <th scope="col" className="px-3 py-2">Où en est-elle</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td colSpan={4} className="px-3 py-4 text-slate-600">Aucune candidature pour l&apos;instant.</td>
              </tr>
            ) : (
              rows.slice(0, 50).map((r) => (
                <tr key={`${r.company_id}-${r.opportunity_id}`} className="border-t border-slate-100 align-top">
                  <td className="px-3 py-2 whitespace-nowrap text-slate-600">{formatDateTime(r.updated_at)}</td>
                  <td className="px-3 py-2 font-medium text-navy">{r.company?.name ?? "—"}</td>
                  <td className="px-3 py-2">
                    <Link href={`/opportunites/${r.opportunity_id}`} className="text-navy hover:underline">
                      {opp.get(r.opportunity_id) ?? "Voir l'offre"}
                    </Link>
                  </td>
                  <td className="px-3 py-2">
                    <span className="rounded-full bg-teal-50 px-2 py-0.5 text-xs font-semibold whitespace-nowrap text-teal-800 ring-1 ring-teal/20">{STAGE_LABEL[r.stage] ?? r.stage}</span>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </section>

      <section className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
        <table className="w-full min-w-[48rem] text-sm">
          <caption className="px-3 pt-3 text-left font-semibold text-navy">Activité jour par jour (30 jours)</caption>
          <thead className="bg-canvas text-left text-slate-600">
            <tr>
              <th scope="col" className="px-3 py-2">Date</th>
              <th scope="col" className="px-3 py-2">Qui</th>
              <th scope="col" className="px-3 py-2">Offre</th>
              <th scope="col" className="px-3 py-2">Action</th>
            </tr>
          </thead>
          <tbody>
            {activity.length === 0 ? (
              <tr>
                <td colSpan={4} className="px-3 py-4 text-slate-600">Aucune activité sur 30 jours.</td>
              </tr>
            ) : (
              activity.slice(0, 100).map((a, i) => (
                <tr key={i} className="border-t border-slate-100 align-top">
                  <td className="px-3 py-2 whitespace-nowrap text-slate-600">{formatDateTime(a.created_at)}</td>
                  <td className="px-3 py-2">
                    <p className="font-medium text-navy">{co.get(a.company_id)?.name ?? "—"}</p>
                    {a.user_id && userName.get(a.user_id) && <p className="text-xs text-slate-500">{userName.get(a.user_id)}</p>}
                  </td>
                  <td className="px-3 py-2 text-slate-700">{opp.get(a.opportunity_id) ?? "—"}</td>
                  <td className="px-3 py-2">
                    <span className="rounded-full bg-navy/10 px-2 py-0.5 text-xs font-semibold text-navy">{KIND_LABEL[a.kind] ?? a.kind}</span>
                    {a.kind !== "NOTE" && <p className="mt-1 text-xs text-slate-500">{a.body}</p>}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white p-4">
        <h2 className="font-semibold text-navy">Dernières questions posées à l&apos;assistant</h2>
        <p className="mt-1 text-sm text-slate-600">Pour vérifier la qualité des réponses et repérer les besoins fréquents.</p>
        {asked.length === 0 ? (
          <p className="mt-4 text-slate-600">Aucune question pour l&apos;instant.</p>
        ) : (
          <ul className="mt-4 space-y-3">
            {asked.slice(0, 50).map((q, i) => (
              <li key={i} className="rounded-xl bg-slate-50 p-3 ring-1 ring-slate-200">
                <p className="text-xs text-slate-500">
                  {formatDateTime(q.created_at)} · {co.get(q.company_id)?.name} · {opp.get(q.opportunity_id) ?? "offre"}
                </p>
                <p className="mt-1 font-semibold text-navy">{q.question}</p>
                <details className="mt-1">
                  <summary className="cursor-pointer text-sm text-teal-800">Voir la réponse</summary>
                  <p className="mt-2 text-sm whitespace-pre-line text-slate-700">{q.answer}</p>
                </details>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
