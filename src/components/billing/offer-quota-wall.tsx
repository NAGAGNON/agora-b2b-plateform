import Link from "next/link";
import { ArrowRight, Check } from "lucide-react";
import { TRIAL_DAYS, WELCOME_MONTHS, WELCOME_PRO_HT, euros, offerPlan } from "@/lib/billing/offer";

export type QuotaReason = "VIEWS" | "DAYS" | "FORMER" | null;

const PRO_GAINS = ["100 fiches d'offres par mois, avec l'annonce officielle", "20 candidatures préparées avec vous, pièce par pièce", "Les nouvelles offres de votre métier chaque matin", "Prévenu dès que l'acheteur publie le gagnant"];

/** Pourquoi l'accès gratuit s'arrête : une phrase simple, sans reproche. */
export function quotaTitle(reason: QuotaReason, plan: string, used: number, limit: number): string {
  if (plan === "PRO") return `Vous avez consulté ${used} offres sur ${limit} ce mois-ci.`;
  if (reason === "FORMER") return "La période gratuite de LinkProB2B est terminée.";
  if (reason === "DAYS") return "Vos 3 jours de découverte sont terminés.";
  return `Vous avez découvert vos ${limit} offres gratuites.`;
}

/**
 * Fin de l'accès gratuit aux fiches (Gratuit : 5 fiches ou 3 jours ; Pro : 100 par mois) : l'essentiel de l'offre,
 * ce que Pro apporte et l'essai avec carte. `welcome` : tarif de bienvenue des nouveaux inscrits.
 */
export function OfferQuotaWall({ title, buyer, deadline, used, limit, plan, reason = null, welcome = false, missed }: {
  title: string; buyer: string | null; deadline: string | null; used: number; limit: number; plan: string; reason?: QuotaReason; welcome?: boolean; missed?: number | null;
}) {
  const fromPro = plan === "PRO";
  const date = deadline ? new Date(deadline).toLocaleDateString("fr-FR", { day: "numeric", month: "long", timeZone: "Europe/Paris" }) : null;
  const pro = offerPlan("PRO");
  return (
    <div className="mx-auto max-w-2xl px-4 py-12" data-testid="offer-wall">
      <div className="rounded-3xl bg-white p-6 shadow-sm ring-1 ring-slate-200 sm:p-8">
        <p className="text-sm font-semibold text-teal-700">{buyer ?? "Appel d'offres"}{date ? ` · réponse avant le ${date}` : ""}</p>
        <h1 className="mt-2 text-xl font-bold text-navy">{title}</h1>
        <div className="mt-6 rounded-2xl bg-teal-50 p-5">
          <p className="font-heading text-lg font-bold text-navy">{quotaTitle(reason, plan, used, limit)}</p>
          {missed ? (
            <p className="mt-2 text-sm font-semibold text-teal-800" data-testid="missed-offers">
              Dans votre métier et votre région, {missed} offre{missed > 1 ? "s" : ""} publiée{missed > 1 ? "s" : ""} ce mois-ci vous attend{missed > 1 ? "ent" : ""} encore.
            </p>
          ) : null}
          {fromPro ? (
            <p className="mt-2 text-sm text-slate-700">Business : fiches et candidatures illimitées, pour toute votre équipe.</p>
          ) : (
            <>
              <p className="mt-3 text-sm text-slate-700">Pour lire cette offre et continuer à répondre, passez à Pro :</p>
              <ul className="mt-2 space-y-1.5 text-sm text-navy">
                {PRO_GAINS.map((g) => (
                  <li key={g} className="flex gap-2">
                    <Check className="mt-0.5 size-4 shrink-0 text-teal-700" aria-hidden /> {g}
                  </li>
                ))}
              </ul>
              <p className="mt-4 flex flex-wrap items-baseline gap-x-2 text-navy">
                <span className="font-heading text-3xl font-extrabold">{euros(welcome ? WELCOME_PRO_HT : pro.priceHT)}</span>
                {welcome && <span className="text-sm text-slate-500 line-through">{euros(pro.priceHT)}</span>}
                <span className="text-sm text-slate-600">HT / mois</span>
              </p>
              {welcome && (
                <p className="mt-1 text-sm font-semibold text-teal-800" data-testid="welcome-price">
                  Tarif de bienvenue les {WELCOME_MONTHS} premiers mois, puis {euros(pro.priceHT)} HT par mois.
                </p>
              )}
            </>
          )}
          <div className="mt-5 flex flex-wrap gap-3">
            <Link href={fromPro ? "/dashboard/abonnement" : "/essai?offre=PRO"} className="inline-flex items-center gap-2 rounded-xl bg-teal px-5 py-3 text-sm font-bold text-navy hover:bg-teal-400">
              {fromPro ? "Passer à Business" : `Essayer Pro ${TRIAL_DAYS} jours gratuitement`} <ArrowRight className="size-4" aria-hidden />
            </Link>
            <Link href="/opportunites" className="inline-flex items-center rounded-xl bg-white px-5 py-3 text-sm font-semibold text-slate-600 ring-1 ring-slate-300 hover:bg-slate-50">Revenir aux offres</Link>
          </div>
          <p className="mt-3 text-xs text-slate-600">
            {fromPro
              ? "Les offres déjà ouvertes ce mois-ci restent accessibles. Le compteur repart à zéro le 1er du mois."
              : `0 € aujourd'hui, carte demandée, arrêt en un clic avant la fin des ${TRIAL_DAYS} jours. Les offres déjà ouvertes et vos candidatures restent accessibles.`}
          </p>
        </div>
      </div>
    </div>
  );
}
