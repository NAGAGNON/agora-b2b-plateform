import { Bell, MessageSquare } from "lucide-react";
import { requireStaff } from "@/lib/auth";
import { CompatibilityCard, CompatibilityTeaser } from "@/components/opportunities/compatibility-card";
import type { CompatCompany, CompatOffer } from "@/lib/compatibility";
import { OfferQuotaWall } from "@/components/billing/offer-quota-wall";
import { PRIVATE_METADATA } from "@/lib/seo";
import { CandidatureFreeLimits, CreditBadge, CreditsPricing, CreditSummaryCard, FreeTeasers, FreeWelcome, ProUpgradePage, OutOfCredits, PlanChoice, SubscriptionCredits, TrialSummary } from "@/components/billing/credits";

export const metadata = { ...PRIVATE_METADATA, title: "Aperçu de l'offre payante" };

// Exemple réaliste pour la note de compatibilité (entreprise et appel d'offres fictifs)
const compatOffer: CompatOffer = { title: "Maintenance des installations de chauffage et ventilation", summary: null, sector_slug: "maintenance-industrielle", department_code: "29", region: "Bretagne", lat: 48.39, lng: -4.49 };
const compatCompany: CompatCompany = { sectors: ["maintenance-industrielle"], skills: [], certifications: ["Qualibat 5211"], department: "29", region: "Bretagne", lat: 48.45, lng: -4.25, radiusKm: 60, zone: null };
const compatReq = { certifications: ["Qualibat 5211 ou équivalent", "RGE"], capacity: ["Chiffre d'affaires annuel d'au moins 300 000 €", "Assurance responsabilité civile professionnelle"] };

const day = (n: number) => new Date(Date.UTC(2026, 11, 26 + n, 9, 30)).toISOString();

/**
 * Aperçu, réservé à l'équipe, des écrans de l'offre par crédits tels que les clients les verront au
 * lancement (exemples de chiffres). Rien de tout cela n'est visible par les clients aujourd'hui.
 */
export default async function OfferPreviewPage() {
  await requireStaff();
  const frame = (id: string, title: string, children: React.ReactNode) => (
    <section id={id} className="scroll-mt-20" data-shot={id}>
      <p className="mb-3 text-xs font-bold tracking-wide text-slate-500 uppercase">{title}</p>
      {children}
    </section>
  );
  return (
    <div className="bg-slate-50/60">
      <div className="container-page space-y-14 py-8 sm:py-12">
        <p className="rounded-xl bg-violet-50 px-4 py-3 text-sm text-violet-900 ring-1 ring-violet-200">Aperçu réservé à l&apos;équipe : chiffres d&apos;exemple, aucun client ne voit ces écrans tant que l&apos;offre payante n&apos;est pas lancée.</p>

        {frame("tarifs", "0. La page Tarifs", <CreditsPricing />)}

        {frame("choix", "1. Après l'inscription : choisir sa formule", <PlanChoice hrefs={{ FREE: "#bienvenue", PRO: "#essai", BUSINESS: "#essai", yearly: { PRO: "#essai", BUSINESS: "#essai" } }} />)}

        {frame("bienvenue", "2. S'il choisit Gratuit", <FreeWelcome renewsAt={day(0)} />)}

        {frame("essai", "3. S'il choisit Pro ou Business : l'essai de 7 jours", <div className="grid gap-5 lg:grid-cols-2"><TrialSummary plan="PRO" start={day(-30)} /><TrialSummary plan="BUSINESS" start={day(-30)} /></div>)}

        {frame(
          "solde",
          "4. Le solde, toujours visible en haut à côté du nom",
          <div className="space-y-5">
            <div className="flex h-16 items-center gap-2 rounded-2xl bg-white px-4 shadow-sm ring-1 ring-slate-200">
              <span className="font-heading text-lg font-extrabold text-navy">
                LinkPro<span className="text-teal">B2B</span>
              </span>
              <span className="ml-auto flex items-center gap-1 sm:gap-2">
                <CreditBadge balance={1} unlimited={false} />
                <MessageSquare className="mx-1 size-5 text-navy" aria-hidden />
                <Bell className="mx-1 size-5 text-navy" aria-hidden />
                <span className="hidden items-center gap-2 rounded-full bg-slate-100 py-1 pr-3 pl-1 text-sm font-semibold text-navy sm:flex">
                  <span className="flex size-7 items-center justify-center rounded-full bg-gradient-to-br from-teal to-electric text-xs font-bold">MD</span> Morgan Durand
                </span>
              </span>
            </div>
            <div className="grid gap-5 md:grid-cols-3">
              <CreditSummaryCard plan="FREE" balance={1} perPeriod={2} renewsAt={day(0)} />
              <CreditSummaryCard plan="PRO" balance={13} perPeriod={20} renewsAt={day(0)} />
              <CreditSummaryCard plan="BUSINESS" balance={null} perPeriod={null} renewsAt={day(0)} />
            </div>
            <div className="flex flex-wrap items-center gap-3 rounded-2xl bg-white p-4 ring-1 ring-slate-200">
              <span className="text-sm text-slate-600">Plus de crédit :</span>
              <CreditBadge balance={0} unlimited={false} />
              <span className="text-sm text-slate-600">Business :</span>
              <CreditBadge balance={null} unlimited />
            </div>
          </div>,
        )}

        {frame("flou", "4 bis. En Gratuit : avantages Pro floutés", <FreeTeasers />)}

        {frame(
          "compatibilite",
          "4 quinquies. Fiche d'un appel d'offres : la note de compatibilité (Pro et Business)",
          <div className="mx-auto max-w-3xl">
            <CompatibilityCard offer={compatOffer} company={compatCompany} requirements={compatReq} tradeName="Maintenance industrielle" opportunityId="apercu" canEdit />
          </div>,
        )}

        {frame(
          "compatibilite-gratuit",
          "4 sexies. La même note en Gratuit : la note visible, le détail flouté",
          <div className="mx-auto max-w-3xl">
            <CompatibilityCard offer={compatOffer} company={compatCompany} requirements={compatReq} tradeName="Maintenance industrielle" opportunityId="apercu-gratuit" locked />
          </div>,
        )}

        {frame(
          "compatibilite-visiteur",
          "4 septies. Visiteur sans compte : l'invitation à voir sa note",
          <div className="mx-auto max-w-3xl">
            <CompatibilityTeaser signedIn={false} />
          </div>,
        )}

        {frame("candidature", "4 ter. Fiche de candidature en Gratuit", <CandidatureFreeLimits />)}

        {frame("pro", "4 quater. Le bouton « Voir » mène ici : pourquoi Pro", <ProUpgradePage founder={false} />)}

        {frame(
          "epuises",
          "5. La seule fenêtre : plus de crédit au moment de commencer une candidature",
          <div className="space-y-8 rounded-[2rem] bg-navy/60 p-4 sm:p-10">
            <OutOfCredits plan="FREE" renewsAt={day(0)} trialEligible={false} founder={false} />
            <OutOfCredits plan="PRO" renewsAt={day(0)} trialEligible={false} founder={false} />
          </div>,
        )}

        {frame(
          "limite",
          "6. Fiche d'offre : fin de la découverte gratuite (nouveaux), puis anciens inscrits",
          <div className="grid gap-5 lg:grid-cols-2">
            <OfferQuotaWall id="00000000-0000-4000-8000-000000000000" title={compatOffer.title} buyer="Ville de Brest" deadline={day(20)} used={5} limit={5} plan="FREE" reason="VIEWS" welcome missed={12} />
            <OfferQuotaWall id="00000000-0000-4000-8000-000000000000" title={compatOffer.title} buyer="Ville de Brest" deadline={day(20)} used={0} limit={5} plan="FREE" reason="FORMER" missed={12} />
          </div>,
        )}

        {frame(
          "fondateur",
          "7. Ancien inscrit sans crédit : Pro au tarif fondateur",
          <div className="rounded-[2rem] bg-navy/60 p-4 sm:p-10">
            <OutOfCredits plan="FREE" renewsAt={day(0)} trialEligible={false} founder />
          </div>,
        )}

        {frame(
          "abonnement",
          "8. Mon abonnement",
          <SubscriptionCredits
            plan="FREE"
            balance={1}
            perPeriod={2}
            renewsAt={day(0)}
            lines={[
              { at: day(-9), label: "Candidature : Entretien des espaces verts — Ville de Brest", amount: -1, balance: 1 },
              { at: day(-30), label: "Crédits du mois (Gratuit)", amount: 2, balance: 2 },
            ]}
          />,
        )}
      </div>
    </div>
  );
}
