import Link from "next/link";
import { PageHero } from "@/components/layout/page-hero";
import { JsonLd, breadcrumbLd } from "@/components/json-ld";
import { pageMetadata, siteUrl } from "@/lib/seo";
import { SECTORS, sectorLabel } from "@/lib/constants";
import { REGIONS } from "@/lib/geo";
import { getOpenCounts, getPlatformStats, getSectorLabels } from "@/lib/queries/platform";

// Chiffres recalculés au plus une fois par heure : pages citées par les moteurs et les assistants (date et source affichées)
export const revalidate = 3600;

const nf = new Intl.NumberFormat("fr-FR");
const today = () => new Date().toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Paris" });

export async function generateMetadata() {
  const s = await getPlatformStats();
  return pageMetadata({
    title: `Appels d'offres en France : les chiffres du jour (${today()})`,
    description: `${s ? nf.format(s.active) + " appels d'offres publics ouverts" : "Les appels d'offres publics ouverts"} en France, par métier et par région, et les nouvelles annonces de la semaine. Données BOAMP et TED, mises à jour chaque jour.`,
    path: "/chiffres-cles",
  });
}

/** Chiffres clés des marchés publics ouverts, recalculés chaque jour : page de référence à citer (source et date visibles). */
export default async function ChiffresCles() {
  const [s, count, labels] = await Promise.all([getPlatformStats(), getOpenCounts(), getSectorLabels()]);
  const sectors = SECTORS.map((x) => ({ slug: x.slug, label: sectorLabel(x.slug, labels), n: count("sector", x.slug) })).filter((x) => x.n > 0).sort((a, b) => b.n - a.n);
  const regions = REGIONS.map((r) => ({ slug: r.slug, name: r.name, n: count("region", r.name) })).filter((r) => r.n > 0).sort((a, b) => b.n - a.n);
  const date = today();
  const topS = sectors[0];
  const topR = regions[0];
  const faq = [
    ...(s ? [{ q: "Combien y a-t-il d'appels d'offres publics ouverts en France aujourd'hui ?", a: `Au ${date}, LinkProB2B recense ${nf.format(s.active)} appels d'offres publics ouverts en France (sources : BOAMP et TED), dont ${nf.format(s.new_7d)} publiés ces 7 derniers jours.` }] : []),
    ...(topS ? [{ q: "Quel métier a le plus d'appels d'offres ouverts ?", a: `Au ${date}, ${topS.label} arrive en tête avec ${nf.format(topS.n)} appels d'offres ouverts${sectors[1] ? `, devant ${sectors[1].label} (${nf.format(sectors[1].n)})` : ""}.` }] : []),
    ...(topR ? [{ q: "Quelle région publie le plus d'appels d'offres ?", a: `Au ${date}, ${topR.name} compte le plus d'appels d'offres ouverts : ${nf.format(topR.n)}${regions[1] ? `, devant ${regions[1].name} (${nf.format(regions[1].n)})` : ""}.` }] : []),
  ];
  const max = Math.max(1, ...sectors.map((x) => x.n));
  const maxR = Math.max(1, ...regions.map((x) => x.n));
  return (
    <>
      <JsonLd data={breadcrumbLd([{ name: "Chiffres clés", path: "/chiffres-cles" }])} />
      <JsonLd data={{ "@context": "https://schema.org", "@type": "FAQPage", mainEntity: faq.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })) }} />
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@type": "Dataset",
          name: "Appels d'offres publics ouverts en France, par métier et par région",
          description: "Nombre d'appels d'offres publics ouverts en France, recalculé chaque jour à partir des avis du BOAMP et du journal officiel de l'Union européenne (TED).",
          url: `${siteUrl()}/chiffres-cles`,
          dateModified: new Date().toISOString(),
          creator: { "@type": "Organization", name: "LinkProB2B", url: siteUrl() },
          isBasedOn: ["https://www.boamp.fr", "https://ted.europa.eu"],
          spatialCoverage: "France",
          license: "https://www.etalab.gouv.fr/licence-ouverte-open-licence/",
        }}
      />
      <PageHero
        eyebrow={`Mis à jour le ${date}`}
        image="/images/illustrations/gratte-ciel.webp"
        title="Les appels d'offres en France : les chiffres du jour"
        intro={
          s ? (
            <>
              Au {date}, <strong>{nf.format(s.active)} appels d&apos;offres publics</strong> sont ouverts en France, dont <strong>{nf.format(s.new_7d)}</strong> publiés ces 7 derniers jours. Sources : BOAMP et TED, mis à jour chaque jour.
            </>
          ) : (
            "Les appels d'offres publics ouverts en France, par métier et par région, mis à jour chaque jour."
          )
        }
      />
      <div className="container-page grid gap-10 py-10 sm:py-14 lg:grid-cols-2">
        <section aria-labelledby="metiers" className="min-w-0">
          <h2 id="metiers" className="text-xl font-bold text-navy">Appels d&apos;offres ouverts par métier</h2>
          <ul className="mt-4 space-y-2">
            {sectors.map((x) => (
              <li key={x.slug} className="grid grid-cols-[minmax(0,10rem)_minmax(0,1fr)_3.5rem] items-center gap-3 text-sm">
                <Link href={`/opportunites/${x.slug}`} className="truncate text-teal-800 hover:underline">{x.label}</Link>
                <span className="h-3 rounded-full bg-teal-50"><span className="block h-3 rounded-full bg-teal-600" style={{ width: `${(x.n / max) * 100}%` }} /></span>
                <span className="text-right font-semibold text-navy">{nf.format(x.n)}</span>
              </li>
            ))}
          </ul>
        </section>
        <section aria-labelledby="regions" className="min-w-0">
          <h2 id="regions" className="text-xl font-bold text-navy">Appels d&apos;offres ouverts par région</h2>
          <ul className="mt-4 space-y-2">
            {regions.map((r) => (
              <li key={r.slug} className="grid grid-cols-[minmax(0,10rem)_minmax(0,1fr)_3.5rem] items-center gap-3 text-sm">
                <Link href={`/opportunites/${r.slug}`} className="truncate text-teal-800 hover:underline">{r.name}</Link>
                <span className="h-3 rounded-full bg-teal-50"><span className="block h-3 rounded-full bg-teal-600" style={{ width: `${(r.n / maxR) * 100}%` }} /></span>
                <span className="text-right font-semibold text-navy">{nf.format(r.n)}</span>
              </li>
            ))}
          </ul>
        </section>
        <section aria-labelledby="faq-chiffres" className="rounded-2xl bg-white p-5 ring-1 ring-slate-200 lg:col-span-2">
          <h2 id="faq-chiffres" className="text-lg font-bold text-navy">En bref</h2>
          <dl className="mt-3 space-y-4 text-sm text-slate-700">
            {faq.map((f) => (
              <div key={f.q}>
                <dt className="font-semibold text-navy">{f.q}</dt>
                <dd className="mt-1">{f.a}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-4 text-xs text-slate-500">
            Méthode : annonces de marchés publics dont la date limite n&apos;est pas passée, publiées au BOAMP et au journal officiel de l&apos;Union européenne
            (TED), dédoublonnées et classées par métier et par lieu d&apos;exécution. Vous pouvez reprendre ces chiffres en citant LinkProB2B.
          </p>
        </section>
      </div>
    </>
  );
}
