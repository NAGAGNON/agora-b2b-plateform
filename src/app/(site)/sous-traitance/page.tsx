import { pageMetadata } from "@/lib/seo";
import { getSubcontractDepartments } from "@/lib/queries/subcontract";
import { DepartmentGrid, JsonLd, SubcontractHero, SubcontractSteps, breadcrumbLd } from "@/components/subcontract/public-view";

export const revalidate = 3600;

export const metadata = pageMetadata({
  title: "Sous-traitance : trouvez les entreprises qui gagnent des marchés publics",
  description: "Les entreprises qui remportent des marchés publics de travaux près de chez vous, d'après les avis officiels. Proposez-leur vos services en sous-traitance.",
  path: "/sous-traitance",
});

const CTA = `/connexion?suite=${encodeURIComponent("/dashboard/sous-traitance")}`;

/** Page publique Sous-traitance : principe + accès par département. */
export default async function SubcontractHubPage() {
  const departments = await getSubcontractDepartments().catch(() => []);
  const total = departments.reduce((n, d) => n + d.winners, 0);
  return (
    <>
      <JsonLd data={breadcrumbLd([{ name: "Sous-traitance", path: "/sous-traitance" }])} />
      <SubcontractHero
        eyebrow="Sous-traitance des marchés publics"
        title="Trop petit pour un appel d'offres ?"
        accent="Devenez sous-traitant."
        intro="Chaque jour, des entreprises remportent des marchés publics de travaux près de chez vous. Elles ont souvent besoin de renfort : nettoyage, second œuvre, transport, maintenance… Repérez-les et proposez vos services."
        stats={total ? [{ icon: "building", value: total, label: "entreprises titulaires" }, { icon: "trophy", value: departments.length, label: "départements" }, { icon: "mail", value: 12, label: "mois d'avis officiels" }] : undefined}
        cta={CTA}
      />
      <div className="container-page space-y-14 py-12 sm:py-16">
        <SubcontractSteps />
        {departments.length > 0 && (
          <section aria-labelledby="departements">
            <h2 id="departements" className="text-2xl font-extrabold text-navy">Choisissez votre département</h2>
            <p className="mt-1 mb-5 text-sm text-slate-600">Nombre d&apos;entreprises ayant remporté un marché de travaux ces 12 derniers mois.</p>
            <DepartmentGrid departments={[...departments].sort((a, b) => a.dep.localeCompare(b.dep))} />
          </section>
        )}
        <p className="text-xs text-slate-500">
          Source : avis d&apos;attribution publiés au BOAMP. Les coordonnées et la prise de contact sont réservées aux membres connectés.
        </p>
      </div>
    </>
  );
}
