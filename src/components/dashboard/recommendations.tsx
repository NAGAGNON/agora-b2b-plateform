import { offerTitle } from "@/lib/readable-offer";
import Link from "next/link";
import { DemoBadge } from "@/components/demo";
import { sectorLabel, type OpportunityOrigin, type OpportunityType } from "@/lib/constants";
import { deadlineLabel } from "@/lib/format";

export type Recommendation = {
  id: string;
  title: string;
  type: OpportunityType;
  origin: OpportunityOrigin;
  sector_slug: string | null;
  city: string | null;
  response_deadline: string | null;
  is_demo: boolean;
  score: number;
  reasons: string[];
};

/** Barème affiché à l'utilisateur : la recommandation est explicable, sans boîte noire. */
export const SCORING_RULES = [
  ["Secteur de votre profil", 30],
  ["Dans votre zone d'intervention (ou votre département : 15)", 25],
  ["Compétences communes (10 par compétence)", 30],
  ["Mots-clés de vos compétences dans l'annonce", 10],
  ["Proche de vos favoris, intérêts et pipeline", 10],
  ["Taille d'entreprise visée", 5],
] as const;

const dayFmt = new Intl.DateTimeFormat("fr-FR", { day: "numeric", timeZone: "Europe/Paris" });
const monthFmt = new Intl.DateTimeFormat("fr-FR", { month: "short", timeZone: "Europe/Paris" });

export function RecommendationList({ items, sectorLabels }: { items: Recommendation[]; sectorLabels: Record<string, string> }) {
  return (
    <ul className="divide-y divide-slate-200">
      {items.map((o) => {
        const due = o.response_deadline ? new Date(o.response_deadline) : null;
        return (
          <li key={o.id} className="grid grid-cols-[3.5rem_minmax(0,1fr)] gap-x-4 px-4 py-5 transition-colors hover:bg-teal-50/60 sm:px-6">
            <div aria-hidden className="flex h-fit flex-col items-center rounded-2xl bg-canvas py-2.5 text-navy">
              <span className="font-heading text-2xl leading-none font-extrabold tabular-nums">{due ? dayFmt.format(due) : "–"}</span>
              <span className="mt-1 text-xs font-semibold">{due ? monthFmt.format(due) : ""}</span>
            </div>
            <div className="min-w-0">
              <p className="flex flex-wrap items-center gap-x-2 text-[13px] text-slate-600">
                {o.sector_slug && <span className="font-semibold text-teal-700">{sectorLabel(o.sector_slug, sectorLabels)}</span>}
                <span aria-hidden>·</span>
                <span>{o.origin === "EXTERNAL" ? "Marché public" : "Besoin publié sur LinkProB2B"}</span>
                {o.is_demo && <DemoBadge />}
              </p>
              <Link href={`/opportunites/${o.id}`} className="mt-1 block text-[17px] leading-snug font-bold text-navy hover:text-teal-700">
                {offerTitle(o.title)}
              </Link>
              <p className="mt-1 text-sm text-slate-600">{[o.city, deadlineLabel(o.response_deadline)].filter(Boolean).join(" · ")}</p>
              <details className="mt-2 text-sm">
                <summary className="inline-flex cursor-pointer items-center gap-1 font-semibold text-teal-700">
                  Pourquoi cette offre <span className="font-normal text-slate-600">({o.score} / 100)</span>
                </summary>
                <ul className="mt-1 list-disc pl-5 text-slate-600">
                  {o.reasons.map((r) => (
                    <li key={r}>{r}</li>
                  ))}
                </ul>
              </details>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
