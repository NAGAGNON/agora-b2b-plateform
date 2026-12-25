import Image from "next/image";
import type { ReactNode } from "react";

/**
 * En-tête commun des pages publiques : fond vert très clair,
 * grand titre et, si fourni, une photo d'illustration (licence libre).
 */
export function PageHero({
  eyebrow,
  title,
  intro,
  image,
  children,
  compact = false,
  before,
}: {
  eyebrow?: string;
  title: ReactNode;
  intro?: ReactNode;
  /** Chemin d'une photo de public/images (décorative) */
  image?: string;
  children?: ReactNode;
  compact?: boolean;
  /** Contenu placé au-dessus du titre (fil d'Ariane…) */
  before?: ReactNode;
}) {
  return (
    <section className="bg-[linear-gradient(180deg,#e3f3ef_0%,#f3faf8_60%,#fff_100%)]">
      <div className={`container-page grid items-center gap-10 ${compact ? "py-8 sm:py-10" : "py-10 sm:py-16"} ${image ? "lg:grid-cols-[1.2fr_0.8fr]" : ""}`}>
        <div className="min-w-0">
          {before}
          {eyebrow && <p className="text-[15px] font-semibold text-teal-700">{eyebrow}</p>}
          <h1 className={`mt-2 leading-[1.08] font-extrabold tracking-[-0.035em] ${compact ? "text-3xl sm:text-4xl" : "text-4xl sm:text-6xl"}`}>{title}</h1>
          {intro && <div className="mt-4 max-w-3xl text-base leading-relaxed text-slate-700 sm:text-lg">{intro}</div>}
          {children && <div className="mt-6">{children}</div>}
        </div>
        {image && (
          <div className="relative hidden aspect-[4/3] overflow-hidden rounded-[1.75rem] lg:block">
            <Image src={image} alt="" fill unoptimized sizes="35vw" className="object-cover" />
          </div>
        )}
      </div>
    </section>
  );
}
