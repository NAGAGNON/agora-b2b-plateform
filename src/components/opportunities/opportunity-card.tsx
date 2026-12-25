import { buyerLabel, marketKind, offerTitle } from "@/lib/readable-offer";
import Link from "next/link";
import { ArrowRight, BadgeCheck, Building2, CalendarClock, Layers, MapPin } from "lucide-react";
import { StatusBadge } from "@/components/ui/status-badge";
import { DemoBadge } from "@/components/demo";
import { CompanyLogo } from "@/components/companies/company-logo";
import { OPPORTUNITY_TYPE_LABELS, sectorLabel, type OpportunityOrigin, type OpportunityType } from "@/lib/constants";
import { getLocationLabel, getSectorLabels } from "@/lib/queries/platform";
import { deadlineLabel, formatBudget, formatDate, isRecent } from "@/lib/format";
import { fitReasons, getFitProfile } from "@/lib/fit";

export type OpportunityCardData = {
  id: string;
  title: string;
  summary: string | null;
  type: OpportunityType;
  origin: OpportunityOrigin;
  effective_status?: string | null;
  sector_slug: string | null;
  city: string | null;
  department_code?: string | null;
  region?: string | null;
  budget_min?: number | null;
  budget_max?: number | null;
  response_deadline: string | null;
  published_at: string | null;
  company_name?: string | null;
  company_verified?: boolean | null;
  company_logo_path?: string | null;
  external_buyer_name?: string | null;
  source_name?: string | null;
  is_demo: boolean;
  distance_km?: number | null;
};

export async function OpportunityCard({ o, headingLevel = 3 }: { o: OpportunityCardData; headingLevel?: 2 | 3 }) {
  const H = headingLevel === 2 ? "h2" : "h3";
  const budget = formatBudget(o.budget_min ?? null, o.budget_max ?? null);
  const deadline = deadlineLabel(o.response_deadline);
  const closed = o.effective_status && o.effective_status !== "PUBLISHED";
  const rawBy = o.origin === "EXTERNAL" ? o.external_buyer_name : o.company_name;
  const by = o.origin === "EXTERNAL" ? buyerLabel(rawBy) || null : rawBy;
  const isNew = isRecent(o.published_at) && !closed;
  const sector = o.sector_slug ? sectorLabel(o.sector_slug, await getSectorLabels()) : null;
  const urgent = Boolean(deadline && !closed && (deadline === "Dernier jour" || /^Encore [1-7] jours?$/.test(deadline)));
  // Résumé des sources externes souvent préfixé par l'acheteur (« OPCO SANTE — Marché de services ») : pas de doublon
  // Projet d'achat public à venir (APProch) : consultation pas encore ouverte, signalé clairement
  const upcoming = (o.summary ?? "").startsWith("Projet à venir");
  const rawSummary = upcoming ? (o.summary ?? "").replace(/^Projet à venir(\s*·\s*)?/, "") || null : o.summary;
  const kind = marketKind(rawSummary);
  const summary = kind ? null : rawSummary && rawBy && rawSummary.startsWith(rawBy) ? rawSummary.slice(rawBy.length).replace(/^\s*[—–-]\s*/, "") || null : rawSummary;
  const typeLabel = o.type !== "EXTERNAL_OPPORTUNITY" ? OPPORTUNITY_TYPE_LABELS[o.type] : null;
  // « Pourquoi cette offre vous concerne » : membre connecté avec une entreprise, offre ouverte
  const fitProfile = closed ? null : await getFitProfile();
  const fit = fitProfile ? fitReasons(o, fitProfile) : [];
  const due = o.response_deadline ? new Date(o.response_deadline) : null;
  const dueDay = due ? new Intl.DateTimeFormat("fr-FR", { day: "numeric", timeZone: "Europe/Paris" }).format(due) : null;
  const dueMonth = due ? new Intl.DateTimeFormat("fr-FR", { month: "short", timeZone: "Europe/Paris" }).format(due) : null;
  return (
    <article className="group relative grid h-full grid-cols-[3.5rem_minmax(0,1fr)] gap-x-4 bg-white px-4 py-5 transition-colors hover:bg-teal-50/60 sm:grid-cols-[4.5rem_minmax(0,1fr)_auto] sm:gap-x-6 sm:px-6">
      {/* La date limite, premier critère de tri d'un candidat */}
      <div aria-hidden className={`flex h-fit flex-col items-center rounded-2xl py-2.5 ${urgent ? "bg-rose-50 text-rose-800" : "bg-canvas text-navy"}`}>
        {dueDay ? (
          <>
            <span className="font-heading text-2xl leading-none font-extrabold tabular-nums sm:text-3xl">{dueDay}</span>
            <span className="mt-1 text-xs font-semibold">{dueMonth}</span>
          </>
        ) : (
          <CalendarClock className="my-2 size-6 text-slate-400" />
        )}
      </div>
      <div className="min-w-0">
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-slate-600">
          {sector && <span className="font-semibold text-teal-700">{sector}</span>}
          {o.origin === "EXTERNAL" ? (
            <>
              {sector && <span aria-hidden>·</span>}
              <span className="sr-only">Opportunité externe référencée, source :</span>
              <span>{upcoming ? "Projet d'achat à venir" : (typeLabel ?? "Opportunité externe")}</span>
              {o.source_name && (
                <>
                  <span aria-hidden>·</span>
                  <span>{o.source_name}</span>
                </>
              )}
            </>
          ) : (
            <span className="inline-flex items-center gap-1 rounded-full bg-teal-700 px-2 py-0.5 text-xs font-semibold text-white">
              <Building2 className="size-3.5" aria-hidden /> Besoin publié sur LinkProB2B
            </span>
          )}
          {upcoming && <span className="rounded-full bg-violet-50 px-2 py-0.5 text-xs font-semibold text-violet-800">Pas encore ouvert</span>}
          {isNew && !upcoming && <span className="rounded-full bg-teal-50 px-2 py-0.5 text-xs font-semibold text-teal-800">Nouveau</span>}
          {closed && <StatusBadge kind="opportunity" status={o.effective_status!} />}
          {o.is_demo && <DemoBadge />}
        </p>
        <H className="mt-1.5 line-clamp-3 text-pretty text-lg leading-snug font-bold text-navy [overflow-wrap:anywhere]">
          <Link href={`/opportunites/${o.id}`} title={offerTitle(o.title, rawBy, o.city)} className="after:absolute after:inset-0 group-hover:text-teal-700 focus:outline-none">
            {offerTitle(o.title, rawBy, o.city)}
          </Link>
        </H>
        {by && (
          <p className="mt-1 flex items-center gap-1.5 text-[15px] text-slate-700">
            {o.origin === "EXTERNAL" && <span className="sr-only">Acheteur : </span>}
            {o.origin === "INTERNAL" && o.company_logo_path && <CompanyLogo name={by} path={o.company_logo_path} size={20} />}
            <span className="truncate">{by}</span>
            {o.origin === "INTERNAL" && o.company_verified && <BadgeCheck className="size-4 shrink-0 text-teal-600" aria-label="Entreprise vérifiée" />}
          </p>
        )}
        {summary && <p className="mt-2 line-clamp-2 text-sm text-slate-600 [overflow-wrap:anywhere]">{summary}</p>}
        <dl className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-1.5 text-sm text-slate-600">
          {(o.city || o.department_code) && (
            <div className="flex min-w-0 items-center gap-1.5">
              <MapPin className="size-4 shrink-0 text-teal-700" aria-hidden />
              <dt className="sr-only">Localisation</dt>
              <dd className="truncate">
                {(await getLocationLabel())(o.city, o.department_code)}
                {o.distance_km != null && <span className="text-slate-500"> · {Math.round(o.distance_km)} km</span>}
              </dd>
            </div>
          )}
          {kind && (
            <div className="flex items-center gap-1.5">
              <Layers className="size-4 shrink-0 text-teal-700" aria-hidden />
              <dt className="sr-only">Nature du marché</dt>
              <dd>{kind}</dd>
            </div>
          )}
          {o.published_at && <div className="text-slate-500">Publiée le {formatDate(o.published_at)}</div>}
        </dl>
        {fit.length > 0 && (
          <p className="mt-3 flex flex-wrap items-center gap-1.5 text-xs font-semibold text-teal-800" data-testid="fit-reasons">
            <span className="sr-only">Pourquoi cette offre vous concerne :</span>
            {fit.map((r) => (
              <span key={r} className="rounded-full bg-teal-50 px-2.5 py-1">
                {r}
              </span>
            ))}
          </p>
        )}
      </div>
      <div className="col-start-2 mt-3 flex items-center gap-4 sm:col-start-3 sm:mt-0 sm:flex-col sm:items-end sm:justify-between">
        {deadline && (
          <p className={`text-sm font-semibold ${urgent ? "text-rose-800" : "text-navy"}`}>
            <span className="sr-only">Échéance : </span>
            {deadline}
          </p>
        )}
        {budget && <p className="text-sm font-semibold text-navy">{budget}</p>}
        <span aria-hidden className="hidden size-10 items-center justify-center rounded-full bg-canvas text-navy transition group-hover:bg-teal-700 group-hover:text-white sm:flex">
          <ArrowRight className="size-5" />
        </span>
      </div>
    </article>
  );
}
