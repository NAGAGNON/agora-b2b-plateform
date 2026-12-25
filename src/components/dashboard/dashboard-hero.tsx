import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { CompanyLogo } from "@/components/companies/company-logo";
import { sectorFamilySlug } from "@/components/opportunities/sector-visual";
import { SECTOR_FAMILIES } from "@/lib/sector-families";

/** Salutation selon l'heure de Paris. */
function greeting(now: number) {
  const h = Number(new Intl.DateTimeFormat("fr-FR", { hour: "numeric", hour12: false, timeZone: "Europe/Paris" }).format(now));
  return h >= 18 || h < 5 ? "Bonsoir" : "Bonjour";
}

/**
 * En-tête du tableau de bord : photo du métier de l'entreprise, logo, salutation et accès directs.
 * Les pastilles n'affichent que des chiffres réels du compte.
 */
export function DashboardHero({
  firstName,
  company,
  sector,
  now,
  chips,
}: {
  firstName: string;
  company: { name: string; logo_path: string | null };
  sector: string | null;
  now: number;
  chips: { label: string; href: string }[];
}) {
  const fam = sectorFamilySlug(sector);
  const family = SECTOR_FAMILIES.find((f) => f.slug === fam);
  const date = new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long", timeZone: "Europe/Paris" }).format(now);
  return (
    <section aria-labelledby="dash-title" className="flex flex-col gap-6 rounded-[1.75rem] bg-pine p-6 text-white sm:p-8 xl:flex-row xl:items-end xl:justify-between">
      <div className="min-w-0">
        <div className="flex items-center gap-3">
          <CompanyLogo name={company.name} path={company.logo_path} size={44} sector={sector} />
          <p className="min-w-0 text-[15px] leading-tight">
            <span className="block truncate font-semibold">{company.name}</span>
            <span className="block text-teal-100 first-letter:uppercase">{family ? family.label : date}</span>
          </p>
        </div>
        <h1 id="dash-title" className="mt-6 text-3xl leading-tight font-extrabold tracking-[-0.03em] text-white sm:text-[2.6rem]">
          {greeting(now)}
          {firstName ? ` ${firstName}` : ""}, prêt à décrocher de nouveaux marchés ?
        </h1>
        {chips.length > 0 && (
          <ul className="mt-4 flex flex-wrap gap-x-6 gap-y-2">
            {chips.map((c) => (
              <li key={c.label}>
                <Link href={c.href} className="group inline-flex items-center gap-1.5 text-[15px] font-medium text-teal-100 underline-offset-4 hover:text-white hover:underline">
                  {c.label} <ArrowRight className="size-4 transition group-hover:translate-x-0.5" aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="flex shrink-0 flex-wrap gap-2">
        <Link href="/opportunites" className="inline-flex h-12 items-center rounded-xl bg-white px-5 font-semibold text-navy transition-colors hover:bg-teal-50">
          Explorer les offres
        </Link>
        <Link href="/publier" className="inline-flex h-12 items-center rounded-xl px-5 font-semibold text-white ring-1 ring-white/40 transition-colors hover:bg-white/10">
          Publier un besoin
        </Link>
      </div>
    </section>
  );
}
