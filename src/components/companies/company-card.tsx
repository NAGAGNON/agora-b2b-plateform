import Link from "next/link";
import { Camera, MapPin, MessageSquareText, ShieldCheck } from "lucide-react";
import { DemoBadge } from "@/components/demo";
import { sectorLabel, type CompanyKind, type CompanySize } from "@/lib/constants";
import { CompanyLogo } from "@/components/companies/company-logo";
import { SafeImage } from "@/components/ui/safe-image";
import { sectorPhoto } from "@/components/opportunities/sector-visual";
import { cleanItems, cleanTagline, placeLabel } from "@/lib/company-display";
import { mainSector } from "@/lib/sector-families";
import { companyPhotoUrl } from "@/lib/storage-urls";

export { CompanyLogo };

export type CompanyCardData = {
  slug: string;
  name: string;
  kind: CompanyKind;
  size?: CompanySize | null;
  city: string | null;
  department_code: string | null;
  logo_path: string | null;
  tagline: string | null;
  sectors: string[];
  skills: string[];
  verified: boolean;
  is_demo: boolean;
  photo_path?: string | null;
  photos_count?: number;
  certifications?: string[] | null;
  founded_year?: number | null;
  available?: boolean;
};

/**
 * Carte d'une entreprise de l'annuaire : sa première réalisation en photo (ou la photo de son métier), son logo,
 * ce qu'elle fait, ses certifications et prestations. Uniquement les informations déclarées par l'entreprise.
 * `eager` : carte visible dès l'ouverture de la page, sa photo est chargée en premier.
 */
export function CompanyCard({ c, eager = false }: { c: CompanyCardData; eager?: boolean }) {
  const main = mainSector(c.sectors);
  const photo = companyPhotoUrl(c.photo_path, "card");
  const skills = cleanItems(c.skills);
  const tagline = cleanTagline(c.tagline) || (skills.length > 1 ? skills.slice(0, 3).join(", ") : main ? sectorLabel(main) : "");
  const chips = [...cleanItems(c.certifications), ...(cleanTagline(c.tagline) ? skills : skills.slice(3)), ...c.sectors.map((s) => sectorLabel(s))].filter((x, i, l) => x.length <= 28 && l.indexOf(x) === i).slice(0, 3);
  const place = placeLabel(c.city, c.department_code) || "France";
  // L'année seulement si elle tient à côté de la ville
  const since = c.founded_year && c.founded_year < new Date().getFullYear() && place.length <= 15 ? `depuis ${c.founded_year}` : null;
  return (
    <article className="group reveal relative flex h-full flex-col overflow-hidden rounded-[1.75rem] bg-white shadow-sm ring-1 ring-slate-200 transition duration-300 hover:-translate-y-1 hover:shadow-[0_24px_50px_-24px_rgb(11_27_52/0.35)] hover:ring-teal/40">
      <div className="relative h-48 shrink-0">
        <div aria-hidden className={`absolute inset-0 overflow-hidden ${photo ? "bg-gradient-to-br from-teal-50 to-slate-200" : "bg-navy"}`}>
          <SafeImage
            src={photo ?? sectorPhoto(main)}
            fallbackSrc={photo ? sectorPhoto(main) : undefined}
            alt=""
            loading={eager ? "eager" : "lazy"}
            decoding="async"
            className={`size-full object-cover transition duration-700 group-hover:scale-105 ${photo ? "" : "opacity-90"}`}
          />
        </div>
        {c.available && (
          <span className="absolute top-3.5 left-3.5 inline-flex items-center gap-1.5 rounded-full bg-white px-3 py-1 text-xs font-bold text-teal-800 shadow">
            <span className="size-2 rounded-full bg-teal" aria-hidden /> Disponible
          </span>
        )}
        {(c.photos_count ?? 0) > 0 && (
          <span className="absolute top-3.5 right-3.5 inline-flex items-center gap-1.5 rounded-full bg-navy-900/75 px-3 py-1 text-xs font-semibold text-white">
            <Camera className="size-3.5" aria-hidden /> {c.photos_count}
            <span className="sr-only"> photo{(c.photos_count ?? 0) > 1 ? "s" : ""} de réalisations</span>
          </span>
        )}
        <div className="absolute -bottom-8 left-5 rounded-2xl bg-white p-1.5 shadow-lg ring-1 ring-slate-200">
          <CompanyLogo name={c.name} path={c.logo_path} size={64} sector={main} />
        </div>
      </div>
      <div className="flex flex-1 flex-col px-5 pt-12 pb-5">
        <h3 className="flex items-center gap-2 text-lg leading-snug font-bold text-navy">
          <Link href={`/entreprises/${c.slug}`} className="after:absolute after:inset-0 group-hover:text-teal-800">
            {c.name}
          </Link>
          {c.verified && <ShieldCheck role="img" aria-label="Entreprise vérifiée" className="size-5 shrink-0 text-teal-600" />}
        </h3>
        {tagline && <p className="mt-1.5 line-clamp-2 text-sm leading-relaxed text-slate-700">{tagline}</p>}
        {(chips.length > 0 || c.is_demo) && (
          <ul className="mt-3 flex flex-wrap gap-1.5">
            {c.is_demo && (
              <li>
                <DemoBadge />
              </li>
            )}
            {chips.map((s) => (
              <li key={s} className="rounded-full bg-teal-50 px-3 py-1 text-xs font-semibold text-teal-800">
                {s}
              </li>
            ))}
          </ul>
        )}
        <div className="mt-auto pt-4">
          <div className="flex items-center justify-between gap-3 border-t border-slate-100 pt-3.5 text-sm">
            <span className="flex min-w-0 items-center gap-1.5 text-slate-600">
              <MapPin className="size-4 shrink-0 text-teal-700" aria-hidden />
              <span className="truncate">
                {place}
                {since && <span className="max-sm:hidden"> · {since}</span>}
              </span>
            </span>
            <span className="flex shrink-0 items-center gap-2">
              <Link
                href={`/entreprises/${c.slug}?message=1`}
                title="Envoyer un message à cette entreprise"
                aria-label="Écrire"
                className="relative z-10 grid size-9 place-items-center rounded-full text-teal-700 ring-1 ring-teal/30 transition hover:bg-teal hover:text-navy"
              >
                <MessageSquareText className="size-4" aria-hidden />
              </Link>
              <span aria-hidden className="font-bold text-teal-700 group-hover:underline">
                Voir la fiche
              </span>
            </span>
          </div>
        </div>
      </div>
    </article>
  );
}
