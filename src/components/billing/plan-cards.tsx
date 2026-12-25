"use client";

import { useState } from "react";
import Link from "next/link";
import { Check } from "lucide-react";
import { FREE_CREDITS, FREE_DAYS, FREE_VIEWS, OFFER_PLANS, PRO_CREDITS, TRIAL_DAYS, WELCOME_MONTHS, WELCOME_PRO_HT, YEAR_FREE_MONTHS, euros, ttc, yearlyHT, type OfferCode } from "@/lib/billing/offer";
import { cn } from "@/lib/cn";

/** Où mène chaque bouton ; l'annuel a ses propres adresses (le choix suit jusqu'au paiement). */
export type PlanHrefs = Record<OfferCode, string> & { yearly: Record<"PRO" | "BUSINESS", string> };

const CARDS: Record<OfferCode, { pitch: string; intro: string; points: string[] }> = {
  FREE: {
    pitch: "Pour découvrir LinkPro.",
    intro: "Compris :",
    points: [`${FREE_VIEWS} offres à ouvrir, sur ${FREE_DAYS} jours`, "Recherche et liste des offres illimitées", "1 alerte chaque matin", `${FREE_CREDITS} candidatures par mois`],
  },
  PRO: {
    pitch: "Pour répondre régulièrement aux appels d'offres.",
    intro: "Tout Gratuit, plus :",
    points: [
      "100 offres par mois, avec l'annonce officielle",
      `${PRO_CREDITS} candidatures préparées avec vous, pièce par pièce`,
      "La note de compatibilité expliquée",
      "La trame du mémoire et les modèles de courriers",
      "Prévenu dès que le gagnant est publié",
    ],
  },
  BUSINESS: {
    pitch: "Pour toute une équipe.",
    intro: "Tout Pro, plus :",
    points: ["Offres et candidatures illimitées", "Alertes illimitées", "Toute l'équipe sur les dossiers"],
  },
};

/**
 * Les trois formules (page des prix après l'inscription, page Tarifs) : une seule mise en avant, bouton juste sous
 * le prix, chaque formule reprend la précédente. Les montants affichés ne sont jamais transmis au paiement.
 */
export function PlanCards({ hrefs, trial, yearlyOpen, freeLabel = "Continuer gratuitement", welcome = false, current = null }: {
  hrefs: PlanHrefs;
  /** Essai avec carte proposé (nouveaux qui n'ont pas encore profité du gratuit) */
  trial: boolean;
  /** Abonnement annuel en vente */
  yearlyOpen: boolean;
  freeLabel?: string;
  /** Tarif de bienvenue (Pro au mois) : affichage seulement, revérifié au paiement */
  welcome?: boolean;
  /** Formule payante déjà prise par l'entreprise */
  current?: OfferCode | null;
}) {
  const [yearly, setYearly] = useState(false);
  return (
    <div data-testid="plan-cards">
      {yearlyOpen && (
        <div className="flex justify-center">
          <div role="radiogroup" aria-label="Paiement" className="inline-flex rounded-xl bg-white p-1 text-[15px] font-semibold ring-1 ring-slate-300">
            {[false, true].map((y) => (
              <button
                key={String(y)}
                type="button"
                role="radio"
                aria-checked={yearly === y}
                onClick={() => setYearly(y)}
                className={cn("rounded-lg px-4 py-2 transition-colors", yearly === y ? "bg-navy text-white" : "text-slate-600 hover:text-navy")}
              >
                {y ? "Par an" : "Par mois"}
                {y && <span className={cn("ml-1.5", yearly ? "text-teal-200" : "text-teal-700")}>{YEAR_FREE_MONTHS} mois offerts</span>}
              </button>
            ))}
          </div>
        </div>
      )}
      <div className="mt-9 grid items-start gap-4 lg:grid-cols-[1fr_1.08fr_1fr] lg:gap-5">
        {OFFER_PLANS.map((p) => {
          const c = CARDS[p.code];
          const pro = p.code === "PRO";
          const free = p.code === "FREE";
          const year = yearly && !free;
          const reduced = welcome && pro && !year;
          const mine = current === p.code;
          const monthly = year ? yearlyHT(p.priceHT) / 12 : reduced ? WELCOME_PRO_HT : p.priceHT;
          const href = current && !free ? "/dashboard/abonnement" : year ? hrefs.yearly[p.code as "PRO" | "BUSINESS"] : hrefs[p.code];
          return (
            <section
              key={p.code}
              aria-label={`Formule ${p.name}`}
              className={cn("rounded-2xl p-6 sm:p-7", pro ? "order-first bg-pine text-teal-100 lg:order-none lg:-mt-3.5 lg:py-10" : "bg-white text-slate-700 ring-1 ring-slate-200")}
            >
              <div className="flex items-center justify-between gap-3">
                <h2 className={cn("font-heading text-[22px] font-extrabold", pro ? "text-white" : "text-navy")}>{p.name}</h2>
                {pro && <span className="rounded-md bg-teal-300 px-2 py-1 text-[13px] font-semibold text-navy">Conseillé</span>}
              </div>
              <p className="mt-1.5 text-[15px] leading-relaxed lg:min-h-12">{c.pitch}</p>
              <p className="mt-3.5 flex items-baseline gap-1.5 whitespace-nowrap">
                <span className={cn("font-heading text-[44px] leading-none font-extrabold tracking-tight", pro ? "text-white" : "text-navy")} data-testid={`price-${p.code.toLowerCase()}`}>{euros(Math.round(monthly * 100) / 100)}</span>
                {reduced && <span className="text-teal-200 line-through">{euros(p.priceHT)}</span>}
                {!free && <span className={cn("text-[15px]", pro ? "text-teal-100" : "text-slate-500")}>HT / mois</span>}
              </p>
              <p className={cn("mt-2 text-sm", pro ? "text-teal-100" : "text-slate-500")}>
                {free ? "Sans carte bancaire" : year ? `soit ${euros(yearlyHT(p.priceHT))} HT par an` : reduced ? `Pendant ${WELCOME_MONTHS} mois, puis ${euros(p.priceHT)}` : `soit ${euros(ttc(p.priceHT))} TTC`}
              </p>
              <Link
                href={href}
                data-testid={`plan-${p.code.toLowerCase()}`}
                className={cn(
                  "mt-5 flex min-h-12 items-center justify-center rounded-xl px-4 py-3 text-center font-bold transition",
                  pro ? "bg-teal text-navy hover:bg-teal-400" : "bg-white text-navy ring-[1.5px] ring-navy ring-inset hover:bg-slate-50",
                )}
              >
                {free ? freeLabel : mine ? "Gérer mon abonnement" : trial && !current ? `Essayer ${TRIAL_DAYS} jours` : `Passer à ${p.name}`}
              </Link>
              <p className={cn("mt-2.5 text-center text-[13.5px] lg:min-h-5", pro ? "text-teal-100" : "text-slate-500")}>
                {free ? "" : mine ? "Votre formule actuelle" : trial && !current ? "0 € aujourd'hui, carte demandée" : year ? "Payé en une fois" : "Sans engagement"}
              </p>
              <p className={cn("mt-5 border-t pt-5 text-[15px] font-bold", pro ? "border-white/20 text-white" : "border-slate-200 text-navy")}>{c.intro}</p>
              <ul className="mt-3 space-y-2.5 text-[15px] leading-snug">
                {c.points.map((x) => (
                  <li key={x} className="flex gap-2.5">
                    <Check className={cn("mt-0.5 size-4 shrink-0", pro ? "text-teal-300" : "text-teal-700")} strokeWidth={3} aria-hidden /> {x}
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
      </div>
    </div>
  );
}
