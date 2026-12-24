"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, X } from "lucide-react";
import { SafeImage } from "@/components/ui/safe-image";

/** `url` : grande version ; `small` : vignette. */
export type GalleryPhoto = { id: string; url: string; small: string; caption: string | null };

/** Réalisations : une grande photo et quatre petites ; un clic ouvre la photo en grand, avec les suivantes. */
export function PhotoGallery({ photos, name }: { photos: GalleryPhoto[]; name: string }) {
  const [at, setAt] = useState<number | null>(null);
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (at !== null && !d.open) d.showModal();
    if (at === null && d.open) d.close();
  }, [at]);
  const move = (n: number) => setAt((i) => (i === null ? i : (i + n + photos.length) % photos.length));
  const shown = photos.slice(0, photos.length > 2 ? 5 : 2);
  const more = photos.length - shown.length;
  const alt = (p: GalleryPhoto, i: number) => p.caption ?? `Réalisation ${i + 1} de ${name}`;
  const current = at === null ? null : photos[at];
  const shape = (i: number) => (shown.length > 2 && i === 0 ? "aspect-[4/3] sm:aspect-square" : shown.length > 2 ? "aspect-square" : "aspect-[4/3] max-h-96");
  return (
    <>
      <ul className={`grid gap-3 ${shown.length === 1 ? "" : shown.length === 2 ? "grid-cols-2" : "grid-cols-2 sm:grid-cols-4"}`} data-testid="company-photos">
        {shown.map((p, i) => (
          <li key={p.id} className={shown.length > 2 && i === 0 ? "col-span-2 row-span-2" : ""}>
            <button type="button" onClick={() => setAt(i)} className="group relative block size-full overflow-hidden rounded-2xl bg-slate-100 focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-teal" aria-label={`Agrandir : ${alt(p, i)}`}>
              <SafeImage src={shown.length > 2 && i > 0 ? p.small : p.url} alt={alt(p, i)} loading="lazy" className={`size-full object-cover transition duration-500 group-hover:scale-105 ${shape(i)}`} fallback={<span className={`grid w-full place-items-center p-4 text-center text-sm text-slate-600 ${shape(i)}`}>Photo momentanément indisponible</span>} />
              {more > 0 && i === shown.length - 1 && (
                <span className="absolute inset-0 grid place-items-center bg-navy/65 text-lg font-bold text-white">
                  + {more} photo{more > 1 ? "s" : ""}
                </span>
              )}
            </button>
          </li>
        ))}
      </ul>
      <dialog
        ref={ref}
        onClose={() => setAt(null)}
        onClick={(e) => e.target === ref.current && setAt(null)}
        onKeyDown={(e) => {
          if (e.key === "ArrowRight") move(1);
          if (e.key === "ArrowLeft") move(-1);
        }}
        aria-label={`Réalisations de ${name}`}
        className="m-auto w-[calc(100%-1.5rem)] max-w-5xl bg-transparent p-0 text-white backdrop:bg-navy-900/85 backdrop:backdrop-blur-sm"
      >
        {current && at !== null && (
          <figure className="relative">
            <SafeImage key={current.id} src={current.url} fallbackSrc={current.small} alt={alt(current, at)} className="max-h-[80dvh] w-full rounded-2xl object-contain" />
            <figcaption className="mt-3 flex items-center justify-between gap-4 text-sm">
              <span>{current.caption}</span>
              <span className="shrink-0 text-white/80">
                {at + 1} sur {photos.length}
              </span>
            </figcaption>
            <button type="button" onClick={() => setAt(null)} aria-label="Fermer" className="absolute top-3 right-3 grid size-11 place-items-center rounded-full bg-navy/80 hover:bg-navy">
              <X className="size-5" aria-hidden />
            </button>
            {photos.length > 1 && (
              <>
                <button type="button" onClick={() => move(-1)} aria-label="Photo précédente" className="absolute top-1/2 left-3 grid size-11 -translate-y-1/2 place-items-center rounded-full bg-navy/80 hover:bg-navy">
                  <ChevronLeft className="size-5" aria-hidden />
                </button>
                <button type="button" onClick={() => move(1)} aria-label="Photo suivante" className="absolute top-1/2 right-3 grid size-11 -translate-y-1/2 place-items-center rounded-full bg-navy/80 hover:bg-navy">
                  <ChevronRight className="size-5" aria-hidden />
                </button>
              </>
            )}
          </figure>
        )}
      </dialog>
    </>
  );
}
