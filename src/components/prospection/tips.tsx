import { ExternalLink, Lightbulb, MousePointerClick } from "lucide-react";
import type { Contacted } from "@/lib/prospection-hub";

/** Petite rubrique « Conseils » repliée : des gestes concrets qui augmentent les retours, sans promesse. */
const TIPS = [
  { t: "Répondez vite aux entreprises qui vous écrivent", d: "Un message reçu sur LinkProB2B ? Rappelez ou répondez dans la journée : un appel passe généralement mieux qu'un e-mail, et la première réponse a souvent l'avantage." },
  { t: "Contactez vous-même les entreprises qui vous intéressent", d: "Dans l'annuaire, ouvrez la fiche des entreprises avec qui vous aimeriez travailler (souvent avec leur site) et contactez-les : une démarche directe et ciblée obtient plus de réponses qu'un envoi large." },
  { t: "Appelez les acheteurs des appels d'offres de votre veille", d: "Le nom de l'acheteur figure sur chaque fiche et ses coordonnées dans l'annonce officielle : un appel pour poser une question sur le marché vous fait connaître avant le dépôt." },
  { t: "Ciblez ceux qui achètent votre service", d: "Présentez-vous à vos clients possibles (par exemple le bâtiment, les bureaux, les commerces pour le nettoyage), pas aux entreprises de votre propre métier." },
  { t: "Mettez une offre concrète dans votre annonce", d: "Ce que vous faites, où, et ce que vous proposez (devis, délai, disponibilité), seulement si c'est vrai pour vous : c'est ce qui déclenche une réponse." },
  { t: "Soignez votre fiche", d: "Logo, présentation claire, métiers et zone d'intervention : les entreprises qui reçoivent votre présentation regardent d'abord votre fiche." },
];

export function ProspectionTips() {
  return (
    <details className="group rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200" data-testid="prospection-tips">
      <summary className="flex cursor-pointer list-none items-center gap-2 font-heading font-extrabold text-navy [&::-webkit-details-marker]:hidden">
        <Lightbulb className="size-5 text-teal-700" aria-hidden />
        Conseils pour obtenir plus de retours
        <span className="ml-auto text-sm font-semibold text-teal-700 group-open:hidden">Voir</span>
      </summary>
      <ul className="mt-3 grid gap-3 sm:grid-cols-2">
        {TIPS.map((x) => (
          <li key={x.t} className="rounded-xl bg-slate-50 p-3 text-sm ring-1 ring-slate-200">
            <p className="font-semibold text-navy">{x.t}</p>
            <p className="mt-1 text-slate-600">{x.d}</p>
          </li>
        ))}
      </ul>
    </details>
  );
}

/**
 * Entreprises qui ont ouvert la fiche du client depuis sa présentation : les plus intéressées, à
 * recontacter en priorité (nom, ville, activité, site officiel quand il est connu).
 */
export function InterestedCompanies({ list }: { list: Contacted[] }) {
  const seen = new Set<string>();
  const items = list
    .filter((c) => (seen.has(`${c.name}|${c.city}`) ? false : (seen.add(`${c.name}|${c.city}`), true)))
    .sort((a, b) => String(b.openedAt ?? b.at).localeCompare(String(a.openedAt ?? a.at)))
    .slice(0, 30);
  if (!items.length) return null;
  const site = (w: string) => (/^https?:\/\//i.test(w) ? w : `https://${w}`);
  return (
    <section className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-violet-200" data-testid="interested-companies">
      <h2 className="flex items-center gap-2 font-heading text-lg font-extrabold text-navy">
        <MousePointerClick className="size-5 text-violet-600" aria-hidden /> Entreprises intéressées : à recontacter
      </h2>
      <p className="mt-1 text-sm text-slate-600">
        Elles ont ouvert votre fiche après votre présentation. Contactez-les rapidement (par téléphone si leur site l&apos;indique) : c&apos;est là que vos chances sont les meilleures.
      </p>
      <ul className="mt-3 divide-y divide-slate-100">
        {items.map((c) => (
          <li key={`${c.name}|${c.city}`} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
            <span className="min-w-0">
              <span className="font-semibold text-navy">{c.name}</span>
              <span className="text-slate-500">{[c.city, c.activity].filter(Boolean).map((x) => ` · ${x}`).join("")}</span>
            </span>
            {c.website ? (
              <a href={site(c.website)} target="_blank" rel="noopener noreferrer nofollow" className="inline-flex items-center gap-1 font-semibold text-teal-700 underline">
                Site de l&apos;entreprise <ExternalLink className="size-3.5" aria-hidden />
              </a>
            ) : (
              <a href={`https://annuaire-entreprises.data.gouv.fr/rechercher?terme=${encodeURIComponent(`${c.name} ${c.city ?? ""}`.trim())}`} target="_blank" rel="noopener noreferrer nofollow" className="inline-flex items-center gap-1 font-semibold text-teal-700 underline">
                Fiche officielle <ExternalLink className="size-3.5" aria-hidden />
              </a>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
