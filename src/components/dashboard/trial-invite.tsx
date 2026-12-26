import Link from "next/link";
import { ArrowRight, Rocket } from "lucide-react";
import { trialAllowed } from "@/lib/billing/discovery";
import { cardTrial } from "@/lib/billing/card-trial";
import { companyPlan } from "@/lib/billing/entitlements";

/**
 * Lancement payant : invitation des membres en offre Gratuite à passer à Pro (essai seulement pour qui n'a pas
 * encore profité du gratuit).
 * N'apparaît que lorsque l'essai est ouvert, jamais pour une entreprise déjà abonnée ou en essai.
 */
export async function TrialInvite({ userId, companyId }: { userId: string; companyId: string | null }) {
  if (!companyId) return null;
  const trial = await cardTrial();
  if (!trial.enabled) return null;
  if ((await companyPlan(companyId)) !== "FREE") return null;
  const withTrial = await trialAllowed(userId, companyId);
  return (
    <div className="flex flex-col gap-4 rounded-2xl bg-navy p-5 text-white sm:flex-row sm:items-center" data-testid="trial-invite">
      <span className="flex size-12 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-teal to-electric">
        <Rocket className="size-6" aria-hidden />
      </span>
      <div className="flex-1">
        <p className="font-semibold">Nouveau : les offres Pro et Business sont ouvertes</p>
        <p className="text-sm text-slate-300">
          {withTrial ? `Essayez Pro ${trial.days} jours, sans engagement` : "Passez à Pro, sans engagement"} : fiche synthèse de chaque appel d&apos;offres, besoins en avant-première, alertes illimitées.
          {withTrial && " Rien n'est débité avant la fin de l'essai."}
        </p>
      </div>
      <Link href="/essai" className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-teal px-5 py-3 font-semibold text-navy transition hover:bg-teal-400">
        {withTrial ? `Essayer ${trial.days} jours` : "Voir les offres"} <ArrowRight className="size-4" aria-hidden />
      </Link>
    </div>
  );
}
