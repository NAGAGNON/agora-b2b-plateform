import Link from "next/link";

/** Quota de fiches détaillées atteint (Gratuit 5 / Pro 100 par mois) : on montre l'essentiel et l'offre supérieure. */
export function OfferQuotaWall({ title, buyer, deadline, used, limit, plan, missed }: {
  title: string; buyer: string | null; deadline: string | null; used: number; limit: number; plan: string; missed?: number | null;
}) {
  const next = plan === "PRO" ? { name: "Business", text: "Fiches illimitées et candidatures illimitées pour toute votre équipe." } : { name: "Pro", text: "100 fiches détaillées par mois, 20 candidatures guidées et la veille du matin." };
  const date = deadline ? new Date(deadline).toLocaleDateString("fr-FR", { day: "numeric", month: "long", timeZone: "Europe/Paris" }) : null;
  return (
    <div className="mx-auto max-w-2xl px-4 py-12">
      <div className="rounded-3xl bg-white p-8 shadow-sm ring-1 ring-slate-200">
        <p className="text-sm font-semibold text-teal-700">{buyer ?? "Appel d'offres"}{date ? ` · réponse avant le ${date}` : ""}</p>
        <h1 className="mt-2 text-xl font-bold text-slate-900">{title}</h1>
        <div className="mt-6 rounded-2xl bg-teal-50 p-5">
          <p className="font-semibold text-slate-900">Vous avez consulté {used} offres sur {limit} ce mois-ci.</p>
          {missed ? (
            <p className="mt-2 text-sm font-semibold text-teal-800" data-testid="missed-offers">
              Dans votre métier et votre région, {missed} offre{missed > 1 ? "s" : ""} publiée{missed > 1 ? "s" : ""} ce mois-ci vous attend{missed > 1 ? "ent" : ""} encore.
            </p>
          ) : null}
          <p className="mt-1 text-sm text-slate-700">Passez {next.name} pour lire cette fiche en entier, avec le lien vers l&apos;annonce officielle. {next.text}</p>
          <div className="mt-4 flex flex-wrap gap-3">
            <Link href={plan === "PRO" ? "/dashboard/abonnement" : "/essai"} className="rounded-full bg-teal-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-teal-700">{plan === "PRO" ? `Passer ${next.name}` : "Essayer Pro gratuitement 7 jours"}</Link>
            <Link href="/opportunites" className="rounded-full px-5 py-2.5 text-sm font-semibold text-slate-600 ring-1 ring-slate-300 hover:bg-slate-50">Revenir aux offres</Link>
          </div>
          <p className="mt-3 text-xs text-slate-500">Les offres déjà ouvertes ce mois-ci restent accessibles. Le compteur repart à zéro le 1er du mois.</p>
        </div>
      </div>
    </div>
  );
}
