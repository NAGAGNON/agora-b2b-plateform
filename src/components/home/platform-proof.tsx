import Link from "next/link";
import {
  ArrowRight,
  Building2,
  FileSearch,
  Handshake,
  Landmark,
  MapPinned,
  ShieldCheck,
  Sparkles,
  UserRoundPlus,
} from "lucide-react";
import { CompanyLogo } from "@/components/companies/company-logo";
import { CountUp } from "@/components/home/count-up";
import type { PlatformStats, PublicActivity } from "@/lib/queries/platform";

/** Nouveaux membres de la semaine : affichés seulement à partir de ce seuil (jamais un petit chiffre en vitrine). */
const MIN_WEEKLY_MEMBERS = 10;

type Event =
  | {
      kind: "need";
      at: string;
      id: string;
      title: string;
      who: string;
      city: string | null;
    }
  | {
      kind: "joined";
      at: string;
      slug: string;
      name: string;
      city: string | null;
      logo_path: string | null;
    };

/** « aujourd'hui », « hier », « il y a 3 jours »… (heure du serveur, page régénérée régulièrement). */
function ago(at: string, now: number) {
  const days = Math.floor((now - new Date(at).getTime()) / 86_400_000);
  if (days <= 0) return "aujourd'hui";
  if (days === 1) return "hier";
  if (days < 7) return `il y a ${days} jours`;
  if (days < 14) return "la semaine dernière";
  return `il y a ${Math.floor(days / 7)} semaines`;
}

function events(activity: PublicActivity | null): Event[] {
  if (!activity) return [];
  // Les besoins publiés passent avant les arrivées dans l'annuaire (jusqu'à 3), le reste complète
  const needs = activity.needs.slice(0, 3);
  const list: Event[] = [
    ...needs.map((n) => ({
      kind: "need" as const,
      at: n.at,
      id: n.id,
      title: n.title,
      who: n.company,
      city: n.city,
    })),
    ...activity.joined
      .slice(0, 6 - needs.length)
      .map((c) => ({
        kind: "joined" as const,
        at: c.at,
        slug: c.slug,
        name: c.name,
        city: c.city,
        logo_path: c.logo_path,
      })),
  ];
  return list.sort((a, b) => b.at.localeCompare(a.at));
}

const serverNow = () => Date.now();

/**
 * Preuve sociale de l'accueil : ce que la plateforme apporte réellement (appels d'offres ouverts,
 * acheteurs publics, nouveautés du jour, couverture), sources officielles, et l'activité récente
 * des entreprises inscrites (besoins publiés, arrivées dans l'annuaire). Uniquement des données
 * réelles et publiques ; un chiffre trop petit n'est pas affiché.
 */
export function PlatformProof({
  stats,
  activity,
}: {
  stats: PlatformStats | null;
  activity: PublicActivity | null;
}) {
  if (!stats?.active) return null;
  const now = serverNow();
  const feed = events(activity);
  const weekly =
    (stats.members_7d ?? 0) >= MIN_WEEKLY_MEMBERS ? (stats.members_7d ?? 0) : 0;
  const cards = [
    {
      icon: FileSearch,
      value: stats.active,
      label: "appels d'offres et besoins ouverts",
    },
    {
      icon: Landmark,
      value: activity?.buyers ?? 0,
      label: "acheteurs publics avec un marché ouvert",
    },
    {
      icon: Sparkles,
      value: stats.new_24h || stats.new_7d,
      label: stats.new_24h
        ? "nouvelles opportunités en 24 h"
        : "nouvelles opportunités cette semaine",
      plus: true,
    },
    {
      icon: MapPinned,
      value: stats.departments,
      label: "départements couverts",
    },
  ].filter((c) => c.value > 0);

  return (
    <section aria-labelledby="preuve" className="border-y border-slate-200 bg-white py-10 sm:py-12" data-testid="platform-proof">
      <div className="container-page">
        <h2 id="preuve" className="sr-only">
          Une plateforme qui bouge chaque jour
        </h2>
        <dl className="grid grid-cols-2 gap-x-6 gap-y-8 lg:grid-cols-4">
          {cards.map(({ value, label, plus }) => (
            <div key={label} className="flex flex-col-reverse justify-end">
              <dt className="mt-1 text-[15px] text-slate-600">{label}</dt>
              <dd className="font-heading text-4xl font-extrabold tracking-[-0.03em] text-navy tabular-nums sm:text-5xl">
                {plus ? "+" : ""}
                <CountUp value={value} />
              </dd>
            </div>
          ))}
        </dl>
        {stats.sources.length > 0 && <p className="mt-6 text-sm text-slate-600">Chiffres réels, mis à jour automatiquement. Sources officielles : {stats.sources.join(" · ")}</p>}

        {(feed.length > 0 || weekly > 0) && (
          <div className="mt-10 rounded-3xl bg-canvas p-5 ring-1 ring-slate-200 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h3 className="font-bold text-navy">
                Activité récente des entreprises
              </h3>
              {weekly > 0 && (
                <p className="inline-flex items-center gap-2 rounded-full bg-teal-50 px-3 py-1 text-sm font-semibold text-teal-800 ring-1 ring-teal-200">
                  <UserRoundPlus className="size-4" aria-hidden /> +{weekly}{" "}
                  professionnels inscrits cette semaine
                </p>
              )}
            </div>
            {feed.length > 0 && (
              <ul className="mt-4 grid gap-3 md:grid-cols-2">
                {feed.map((e) => (
                  <li
                    key={e.kind === "need" ? `n-${e.id}` : `j-${e.slug}`}
                    className="min-w-0"
                  >
                    <Link
                      href={
                        e.kind === "need"
                          ? `/opportunites/${e.id}`
                          : `/entreprises/${e.slug}`
                      }
                      className="group flex h-full min-w-0 items-start gap-3 rounded-2xl p-3 transition hover:bg-white"
                    >
                      {e.kind === "need" ? (
                        <span
                          className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-teal-50 text-teal-700 ring-1 ring-teal-200"
                          aria-hidden
                        >
                          <Handshake className="size-5" />
                        </span>
                      ) : (
                        <span className="shrink-0 rounded-xl bg-white p-0.5">
                          <CompanyLogo
                            name={e.name}
                            path={e.logo_path}
                            size={36}
                          />
                        </span>
                      )}
                      <span className="min-w-0 flex-1 text-sm">
                        <span className="block text-navy/90">
                          {e.kind === "need" ? (
                            <>
                              <strong className="font-semibold text-navy">
                                {e.who}
                              </strong>{" "}
                              cherche un prestataire
                            </>
                          ) : (
                            <>
                              <strong className="font-semibold text-navy">
                                {e.name}
                              </strong>{" "}
                              a rejoint l&apos;annuaire
                            </>
                          )}
                        </span>
                        {e.kind === "need" && (
                          <span className="mt-0.5 line-clamp-1 [overflow-wrap:anywhere] text-teal-800 group-hover:underline">
                            « {e.title} »
                          </span>
                        )}
                        <span className="mt-0.5 block text-xs text-slate-600">
                          {e.city ? `${e.city} · ` : ""}
                          {ago(e.at, now)}
                        </span>
                      </span>
                      {e.kind === "need" ? (
                        <ArrowRight
                          className="mt-1 size-4 shrink-0 text-navy/40 transition group-hover:translate-x-0.5 group-hover:text-teal-700"
                          aria-hidden
                        />
                      ) : (
                        <Building2
                          className="mt-1 size-4 shrink-0 text-navy/30"
                          aria-hidden
                        />
                      )}
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
