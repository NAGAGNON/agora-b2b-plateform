import { redirect } from "next/navigation";
import { requireSession } from "@/lib/auth";
import { PlanChoice } from "@/components/billing/credits";
import { yearlyAvailable } from "@/lib/billing/stripe";
import { trialAllowed, welcomePrice } from "@/lib/billing/discovery";
import { cardTrial } from "@/lib/billing/card-trial";
import { safeInternalPath } from "@/lib/safe-path";
import { PRIVATE_METADATA } from "@/lib/seo";

export const metadata = { ...PRIVATE_METADATA, title: "Choisir ma formule" };

/**
 * Juste après l'inscription : les prix affichés, « Gratuit » en un clic ou l'essai avec carte.
 * Fermée tant que l'offre payante n'est pas lancée (l'équipe en voit l'aperçu).
 */
export default async function PlanPage(props: PageProps<"/formule">) {
  const session = await requireSession("/formule");
  const suite = safeInternalPath((await props.searchParams).suite);
  // Venu d'un bouton « Essayer » : s'il choisit finalement Gratuit, il va vers les offres, pas vers le paiement
  const next = suite.startsWith("/essai") ? "/opportunites" : suite;
  if (!(await cardTrial()).enabled && !session.isStaff) redirect(next);
  // L'essai se prend au nom de l'entreprise : on la crée d'abord si besoin (30 secondes), puis la page de l'essai s'ouvre
  const pay = (plan: "PRO" | "BUSINESS", year = false) => {
    const checkout = `/essai?offre=${plan}${year ? "&periode=an" : ""}`;
    return session.activeCompany ? checkout : `/onboarding/entreprise?${new URLSearchParams({ suite: checkout })}`;
  };
  const companyId = session.activeCompany?.company.id ?? null;
  const [withTrial, welcome] = await Promise.all([trialAllowed(session.userId, companyId), welcomePrice(session.userId, companyId)]);
  return (
    <div className="container-page max-w-6xl py-10 sm:py-14">
      <PlanChoice trial={withTrial} welcome={welcome} yearlyOpen={yearlyAvailable("PRO")} hrefs={{ FREE: next, PRO: pay("PRO"), BUSINESS: pay("BUSINESS"), yearly: { PRO: pay("PRO", true), BUSINESS: pay("BUSINESS", true) } }} />
    </div>
  );
}
