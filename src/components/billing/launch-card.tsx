import Link from "next/link";
import { Sparkles } from "lucide-react";
import type { CompanyOfferState, MarketPulse } from "@/lib/billing/founder";
import { FOUNDER_PRICE_HT, daysLeft } from "@/lib/billing/founder";
import { formatEuros } from "@/lib/billing/plans";
import { buttonClasses } from "@/components/ui/button";

const nf = new Intl.NumberFormat("fr-FR");

export type LaunchCardProps = {
  state: CompanyOfferState | null; // null : pas encore d'entreprise
  pulse: MarketPulse | null;
  seatsLeft: number;
  endsAt: string | null;
  now: number;
};

/**
 * Encart de l'espace membre pendant l'offre de lancement : une phrase, un bouton.
 * Pro déjà offert (avec barre des jours restants), tarif fondateur à prendre, sans entreprise.
 */
export function LaunchCard({ state, pulse, seatsLeft, now }: LaunchCardProps) {
  if (state?.paid) return null;
  const price = `${formatEuros(FOUNDER_PRICE_HT)}/mois les 3 premiers mois`;
  const seats = seatsLeft > 0 ? `${seatsLeft} place${seatsLeft > 1 ? "s" : ""} au tarif fondateur` : null;
  const market = pulse && pulse.france > 0 ? `${nf.format(pulse.france)} offres de votre métier ce mois-ci` : null;

  let title: string;
  let sub: string | null;
  let action: React.ReactNode;
  let progress: number | null = null;
  if (!state) {
    title = "Votre tarif fondateur vous attend";
    sub = `Créez votre fiche en 30 secondes, puis prenez Pro à ${price}.`;
    action = (
      <Link href="/onboarding/entreprise?suite=%2Fdashboard" className={buttonClasses({ size: "sm", className: "btn-shine shrink-0" })}>
        Créer ma fiche
      </Link>
    );
  } else if (state.trialActive) {
    const d = daysLeft(state.trialEndsAt, now);
    title = `Pro activé · ${d} jour${d > 1 ? "s" : ""} restant${d > 1 ? "s" : ""}`;
    sub = `Gardez-le à ${price}.`;
    progress = Math.max(4, Math.min(100, (d / 30) * 100));
    action = (
      <Link href="/offre-fondateur" className={buttonClasses({ size: "sm", className: "btn-shine shrink-0" })}>
        Garder Pro
      </Link>
    );
  } else {
    title = `Pro à ${price}`;
    sub = "La période gratuite se termine bientôt : gardez tout à moitié prix.";
    action = (
      <Link href="/offre-fondateur" className={buttonClasses({ size: "sm", className: "btn-shine shrink-0" })}>
        En profiter
      </Link>
    );
  }

  const meta = [market, seats].filter(Boolean).join(" · ");
  return (
    <div className="relative mb-6 overflow-hidden rounded-2xl bg-navy text-white shadow-[0_18px_40px_-20px_rgb(20_194_173/0.6)] ring-1 ring-white/10" data-testid="launch-card">
      <div aria-hidden className="pointer-events-none absolute -top-16 -right-10 size-56 animate-aurora rounded-full bg-violet/30 blur-3xl" />
      <div aria-hidden className="pointer-events-none absolute -bottom-20 left-10 size-56 animate-aurora rounded-full bg-teal/25 blur-3xl [animation-delay:-6s]" />
      <div className="relative flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
        <div className="flex items-center gap-3">
          <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-teal/40 to-violet/40 text-white ring-1 ring-white/15">
            <Sparkles className="size-5" aria-hidden />
          </span>
          <div>
            <p className="font-bold">{title}</p>
            {sub && <p className="text-sm text-white/80">{sub}</p>}
            {meta && <p className="mt-0.5 text-xs text-teal-300">{meta}</p>}
          </div>
        </div>
        {action}
      </div>
      {progress !== null && (
        <div className="relative h-1.5 bg-white/10" aria-hidden>
          <div className="h-full animate-shimmer bg-[linear-gradient(90deg,var(--color-teal),var(--color-glow),var(--color-violet),var(--color-teal))] bg-[length:200%_auto]" style={{ width: `${progress}%` }} />
        </div>
      )}
    </div>
  );
}
