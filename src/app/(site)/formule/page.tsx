import { redirect } from "next/navigation";
import { requireSession } from "@/lib/auth";
import { PlanChoice } from "@/components/billing/credits";
import { trialAllowed } from "@/lib/billing/discovery";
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
  const next = safeInternalPath((await props.searchParams).suite);
  if (!(await cardTrial()).enabled && !session.isStaff) redirect(next);
  // L'essai se prend au nom de l'entreprise : on la crée d'abord si besoin (30 secondes), puis la page de l'essai s'ouvre
  const pay = (plan: "PRO" | "BUSINESS") =>
    session.activeCompany ? `/essai?offre=${plan}` : `/onboarding/entreprise?${new URLSearchParams({ suite: `/essai?offre=${plan}` })}`;
  const withTrial = await trialAllowed(session.userId, session.activeCompany?.company.id ?? null);
  return (
    <div className="container-page py-8 sm:py-12">
      <PlanChoice trial={withTrial} companyName={session.activeCompany?.company.name ?? null} hrefs={{ FREE: next, PRO: pay("PRO"), BUSINESS: pay("BUSINESS") }} />
    </div>
  );
}
