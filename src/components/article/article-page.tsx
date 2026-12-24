import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";
import { CalendarCheck, ChevronRight, Clock } from "lucide-react";
import { ButtonLink } from "@/components/ui/button";
import { typo } from "@/lib/article-layout";
import { ArticleToc, ArticleTocMobile, type TocItem } from "@/components/article/toc";
import { ArticleCard, type ArticleCardData } from "@/components/article/blocks";

type Cta = { title: string; text: string; primary: { href: string; label: string }; secondary?: { href: string; label: string } };

/**
 * Page d'article (guide, analyse, comparatif) : photo et repères en tête, sommaire qui suit la lecture,
 * contenu, action, puis articles proches.
 */
export function ArticlePage({
  parent,
  tag,
  title,
  intro,
  image,
  imageAlt = "",
  cover = false,
  minutes,
  date,
  toc,
  cta,
  related,
  notice,
  children,
}: {
  parent: { href: string; label: string };
  tag: string;
  title: string;
  intro: string;
  image?: string;
  imageAlt?: string;
  /** Visuel déjà composé (chiffres et titre) : montré en entier */
  cover?: boolean;
  minutes: number;
  date?: string;
  toc: TocItem[];
  cta: Cta;
  related: ArticleCardData[];
  notice?: ReactNode;
  children: ReactNode;
}) {
  return (
    <>
      <div aria-hidden className="read-progress" />
      <header className="relative isolate overflow-hidden border-b border-slate-200 bg-gradient-to-b from-sky via-white to-white">
        <div aria-hidden className="pointer-events-none absolute inset-0 -z-10">
          <div className="bg-tech-grid-light absolute inset-0" />
          <div className="absolute -top-32 right-0 size-96 animate-aurora rounded-full bg-teal/15 blur-3xl" />
        </div>
        <div className={`container-page grid items-center gap-6 py-6 sm:py-10 lg:gap-12 ${image ? "lg:grid-cols-[1.1fr_0.9fr]" : ""}`}>
          <div className="min-w-0">
            <nav aria-label="Fil d'Ariane" className="flex items-center gap-1.5 text-sm text-slate-600">
              <Link href={parent.href} className="font-medium hover:text-teal-700 hover:underline">
                {parent.label}
              </Link>
              <ChevronRight className="size-4 text-slate-400" aria-hidden />
              <span className="font-semibold text-teal-700">{tag}</span>
            </nav>
            <h1 className="mt-4 animate-rise text-[1.75rem] leading-[1.15] font-extrabold text-balance sm:text-4xl lg:text-[2.75rem]">{typo(title)}</h1>
            <p className="mt-4 max-w-2xl text-base leading-7 text-slate-700 sm:text-lg sm:leading-8">{typo(intro)}</p>
            <ul className="mt-5 flex flex-wrap gap-x-5 gap-y-2 text-sm text-slate-600">
              <li className="inline-flex items-center gap-1.5">
                <Clock className="size-4 text-teal-700" aria-hidden /> {minutes} min de lecture
              </li>
              {date && (
                <li className="inline-flex items-center gap-1.5">
                  <CalendarCheck className="size-4 text-teal-700" aria-hidden /> {date}
                </li>
              )}
            </ul>
          </div>
          {image && (
            <div className={`relative overflow-hidden rounded-3xl bg-sky shadow-xl ring-1 ring-slate-200 ${cover ? "aspect-[1200/630]" : "aspect-[16/10]"}`}>
              <Image src={image} alt={imageAlt} fill unoptimized priority sizes="(min-width: 1024px) 42vw, 100vw" className="object-cover" />
            </div>
          )}
        </div>
      </header>

      <div className="container-page grid gap-10 py-8 sm:py-12 lg:grid-cols-[minmax(0,1fr)_17.5rem] lg:gap-14">
        <article className="min-w-0 space-y-10 sm:space-y-14">
          {notice}
          <ArticleTocMobile items={toc} />
          {children}
        </article>
        <aside className="hidden lg:block">
          <div className="sticky top-24 space-y-6">
            <ArticleToc items={toc} />
            <div className="rounded-2xl bg-sky p-5">
              <p className="font-heading leading-snug font-bold text-navy">{cta.title}</p>
              <ButtonLink href={cta.primary.href} size="sm" full className="mt-4">
                {cta.primary.label}
              </ButtonLink>
            </div>
          </div>
        </aside>
      </div>

      <section className="container-page pb-12">
        <div className="relative isolate overflow-hidden rounded-3xl bg-gradient-to-br from-navy via-navy to-petrol px-6 py-10 text-center sm:px-10 sm:py-14">
          <div aria-hidden className="bg-tech-grid absolute inset-0 -z-10" />
          <h2 className="text-2xl font-extrabold text-balance text-white sm:text-3xl">{cta.title}</h2>
          <p className="mx-auto mt-3 max-w-xl leading-7 text-slate-200">{cta.text}</p>
          <div className="mt-6 flex flex-col justify-center gap-3 sm:flex-row">
            <ButtonLink href={cta.primary.href} size="lg">
              {cta.primary.label}
            </ButtonLink>
            {cta.secondary && (
              <ButtonLink href={cta.secondary.href} size="lg" variant="light">
                {cta.secondary.label}
              </ButtonLink>
            )}
          </div>
        </div>
      </section>

      {related.length > 0 && (
        <section className="container-page pb-14">
          <h2 className="text-2xl font-extrabold">À lire ensuite</h2>
          <ul className="mt-5 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {related.map((r) => (
              <li key={r.href}>
                <ArticleCard a={r} />
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
