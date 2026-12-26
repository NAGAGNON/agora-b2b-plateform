import { fitTitle } from "@/lib/awards-pages";
import Link from "next/link";
import { notFound } from "next/navigation";
import { pageMetadata } from "@/lib/seo";
import { departmentName, inDepartment } from "@/lib/departments";
import { SUBCONTRACT_MIN_WINNERS, getSubcontractDepartments, getSubcontractWinners } from "@/lib/queries/subcontract";
import { DepartmentGrid, JsonLd, PublicWinnerTeaser, SubcontractHero, SubcontractSteps, breadcrumbLd } from "@/components/subcontract/public-view";

export const revalidate = 3600;

type Props = { params: Promise<{ departement: string }> };

export async function generateMetadata({ params }: Props) {
  const { departement: dep } = await params;
  const name = departmentName(dep);
  const inName = inDepartment(dep);
  if (!name) return {};
  const winners = await getSubcontractWinners(dep, null).catch(() => []);
  return pageMetadata({
    title: fitTitle(`Sous-traitance ${inName} (${dep}) : qui gagne les marchés ?`, `Sous-traitance ${inName} (${dep}) : marchés gagnés`, `Sous-traitance ${inName} (${dep})`),
    description: `${winners.length || "Les"} entreprises ont remporté des marchés publics de travaux ${inName} ces 12 derniers mois. Proposez-leur vos services en sous-traitance.`,
    path: `/sous-traitance/${dep}`,
    noindex: winners.length < SUBCONTRACT_MIN_WINNERS,
  });
}

/** Page publique par département : les entreprises titulaires (joignables et récentes d'abord). */
export default async function SubcontractDepartmentPage({ params }: Props) {
  const { departement: dep } = await params;
  const name = departmentName(dep);
  const inName = inDepartment(dep);
  if (!name) notFound();
  const [winners, departments] = await Promise.all([getSubcontractWinners(dep, null, 30).catch(() => []), getSubcontractDepartments().catch(() => [])]);
  const cta = `/connexion?suite=${encodeURIComponent(`/dashboard/sous-traitance?dep=${dep}`)}`;
  const wins = winners.reduce((n, w) => n + w.count, 0);
  return (
    <>
      <JsonLd data={breadcrumbLd([{ name: "Sous-traitance", path: "/sous-traitance" }, { name, path: `/sous-traitance/${dep}` }])} />
      <SubcontractHero
        eyebrow={`Sous-traitance · ${name} (${dep})`}
        title={`Ils gagnent des marchés ${inName}.`}
        accent="Proposez-leur vos services."
        intro={`Les entreprises qui ont remporté des marchés publics de travaux ${inName} ces 12 derniers mois, d'après les avis officiels. Créez votre compte pour découvrir qui elles sont et leur proposer vos services.`}
        stats={[
          { icon: "building", value: winners.length, label: "entreprises" },
          { icon: "trophy", value: wins, label: "marchés gagnés" },
          { icon: "mail", value: winners.filter((w) => w.reachable).length, label: "joignables" },
        ]}
        cta={cta}
      />
      <div className="container-page space-y-14 py-12 sm:py-16">
        <nav aria-label="Fil d'Ariane" className="text-sm text-slate-500">
          <Link href="/sous-traitance" className="hover:underline">Sous-traitance</Link> / <span className="text-navy">{name}</span>
        </nav>
        {winners.length > 0 ? (
          <section aria-labelledby="titulaires">
            <h2 id="titulaires" className="text-2xl font-extrabold text-navy">{winners.length} entreprises gagnent des marchés {inName}</h2>
            <p className="mt-1 mb-5 text-sm text-slate-600">Un aperçu : le détail est réservé aux membres connectés.</p>
            <PublicWinnerTeaser winners={winners} cta={cta} />
          </section>
        ) : (
          <p className="rounded-3xl bg-white p-6 text-slate-600 ring-1 ring-slate-200">Aucun marché de travaux attribué ces 12 derniers mois dans ce département.</p>
        )}
        <SubcontractSteps />
        {departments.length > 0 && (
          <section aria-labelledby="autres">
            <h2 id="autres" className="mb-5 text-xl font-bold text-navy">Autres départements</h2>
            <DepartmentGrid departments={[...departments].sort((a, b) => a.dep.localeCompare(b.dep))} current={dep} />
          </section>
        )}
        <p className="text-xs text-slate-500">Source : avis d&apos;attribution publiés au BOAMP. Les entreprises qui ont demandé leur retrait n&apos;apparaissent pas.</p>
      </div>
    </>
  );
}
