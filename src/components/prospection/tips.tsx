import { Lightbulb } from "lucide-react";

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
