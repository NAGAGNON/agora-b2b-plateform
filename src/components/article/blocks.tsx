import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";
import { ArrowRight, Check, ChevronDown, Minus, X } from "lucide-react";
import { ButtonLink } from "@/components/ui/button";
import { listKind, splitLabel as split, splitNumber, typo } from "@/lib/article-layout";

const splitLabel = (x: string) => {
  const l = split(x);
  return l && { label: typo(l.label), text: typo(l.text) };
};

/** Une partie d'article : titre repérable par le sommaire, numéro éventuel dans une pastille. */
export function ArticleSection({ id, heading, children }: { id: string; heading: string; children: ReactNode }) {
  const { number, title } = splitNumber(heading);
  return (
    <section id={id} className="scroll-mt-28">
      <h2 className="flex items-start gap-3 text-2xl leading-tight font-extrabold text-balance sm:text-[1.75rem]">
        {number && (
          <span aria-hidden className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-teal to-electric text-base text-navy">
            {number}
          </span>
        )}
        <span className="min-w-0">{typo(title)}</span>
      </h2>
      <div className="mt-4 space-y-5">{children}</div>
    </section>
  );
}

export function ArticleText({ children }: { children: string }) {
  return <p className="max-w-[68ch] text-[17px] leading-8 text-slate-700 [overflow-wrap:anywhere]">{typo(children)}</p>;
}

/** Liste d'un article, présentée selon son contenu : étapes, points à éviter, situations, cartes ou points à vérifier. */
export function SmartList({ heading, items }: { heading: string; items: string[] }) {
  const kind = listKind(heading, items);

  if (kind === "steps")
    return (
      <ol className="relative space-y-3 before:absolute before:top-6 before:bottom-6 before:left-[1.45rem] before:w-0.5 before:bg-gradient-to-b before:from-teal before:to-electric/40">
        {items.map((x, i) => {
          const l = splitLabel(x);
          return (
            <li key={x} className="reveal relative flex gap-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
              <span aria-hidden className="relative flex size-7 shrink-0 items-center justify-center rounded-full bg-navy text-sm font-bold text-white ring-4 ring-white">
                {i + 1}
              </span>
              <span className="min-w-0 pt-0.5 text-[15px] leading-6 text-slate-700">
                {l ? (
                  <>
                    <strong className="block text-base text-navy">{l.label}</strong>
                    {l.text}
                  </>
                ) : (
                  typo(x)
                )}
              </span>
            </li>
          );
        })}
      </ol>
    );

  if (kind === "choices")
    return (
      <ul className="grid gap-3 sm:grid-cols-2">
        {items.map((x) => {
          const l = splitLabel(x)!;
          return (
            <li key={x} className="reveal flex flex-col rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <span className="text-[15px] leading-6 text-slate-600">{l.label}</span>
              <span className="mt-3 flex items-start gap-2 border-t border-slate-100 pt-3 leading-6 font-semibold text-navy">
                <ArrowRight className="mt-0.5 size-5 shrink-0 text-teal-700" aria-hidden /> {l.text}
              </span>
            </li>
          );
        })}
      </ul>
    );

  if (kind === "cards")
    return (
      <ul className="grid gap-3 sm:grid-cols-2">
        {items.map((x) => {
          const l = splitLabel(x)!;
          return (
            <li key={x} className="reveal rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <strong className="block font-heading text-navy">{l.label}</strong>
              <span className="mt-1.5 block text-[15px] leading-6 text-slate-600">{l.text}</span>
            </li>
          );
        })}
      </ul>
    );

  const look = {
    avoid: { box: "divide-rose-100 bg-rose-50/70", dot: "bg-rose-600", Icon: X },
    limits: { box: "divide-slate-200 bg-sky", dot: "bg-slate-500", Icon: Minus },
    check: { box: "divide-teal/15 bg-teal-50/70", dot: "bg-teal-700", Icon: Check },
  }[kind];
  return (
    <ul className={`divide-y rounded-2xl px-5 py-1 ${look.box}`}>
      {items.map((x) => {
        const l = splitLabel(x);
        return (
          <li key={x} className="flex gap-3 py-3.5 text-[15px] leading-6 text-slate-700">
            <span aria-hidden className={`mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full text-white ${look.dot}`}>
              <look.Icon className="size-3.5" strokeWidth={3} />
            </span>
            <span className="min-w-0">
              {l ? (
                <>
                  <strong className="text-navy">{typo(`${l.label} :`)}</strong> {typo(x.slice(x.indexOf(" : ") + 3))}
                </>
              ) : (
                typo(x)
              )}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

/** « L'essentiel » : trois phrases à retenir avant de lire la suite. */
export function KeyPoints({ points }: { points: string[] }) {
  return (
    <aside aria-label="L'essentiel" className="relative isolate overflow-hidden rounded-3xl bg-navy p-6 text-white sm:p-8" data-testid="article-key-points">
      <div aria-hidden className="bg-tech-grid absolute inset-0 -z-10" />
      <div aria-hidden className="absolute -top-24 -right-16 -z-10 size-64 rounded-full bg-teal/25 blur-3xl" />
      <p className="font-heading text-lg font-bold">L&apos;essentiel</p>
      <ul className="mt-4 grid gap-4 sm:grid-cols-3 sm:gap-6">
        {points.map((p) => (
          <li key={p} className="flex gap-3 text-[15px] leading-6 text-slate-100 sm:block">
            <span aria-hidden className="flex size-7 shrink-0 items-center justify-center rounded-full bg-teal text-navy sm:mb-3">
              <Check className="size-4" strokeWidth={3} />
            </span>
            {typo(p)}
          </li>
        ))}
      </ul>
    </aside>
  );
}

const nf = new Intl.NumberFormat("fr-FR");

/** Chiffres clés d'une analyse, en grand. */
export function KeyNumbers({ items }: { items: { label: string; value: number }[] }) {
  if (!items.length) return null;
  return (
    <div className="relative isolate overflow-hidden rounded-3xl bg-navy p-6 text-white sm:p-8" data-testid="article-key-points">
      <div aria-hidden className="bg-tech-grid absolute inset-0 -z-10" />
      <div aria-hidden className="absolute -top-24 -right-16 -z-10 size-64 rounded-full bg-teal/25 blur-3xl" />
      <dl className="grid grid-cols-2 gap-x-6 gap-y-6 sm:flex sm:justify-between">
        {items.map((k) => (
          <div key={k.label} className="flex flex-col-reverse justify-end">
            <dt className="mt-1 text-sm leading-5 text-slate-200">{k.label}</dt>
            <dd className="font-heading text-4xl font-extrabold text-teal tabular-nums sm:text-5xl">{nf.format(k.value)}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

/** Photo pleine largeur avec une action : coupe la lecture et mène aux offres. */
export function PhotoCta({ image, title, href, label }: { image: string; title: string; href: string; label: string }) {
  return (
    <div className="relative isolate flex min-h-60 items-end overflow-hidden rounded-3xl p-6 sm:min-h-72 sm:p-8">
      <Image src={image} alt="" fill unoptimized sizes="(min-width: 1024px) 60vw, 100vw" className="-z-20 object-cover object-[center_20%]" />
      <div aria-hidden className="absolute inset-0 -z-10 bg-gradient-to-t from-navy via-navy/70 to-navy/10" />
      <div className="max-w-md">
        <p className="font-heading text-xl font-bold text-balance text-white sm:text-2xl">{title}</p>
        <ButtonLink href={href} className="mt-4">
          {label} <ArrowRight className="size-4" aria-hidden />
        </ButtonLink>
      </div>
    </div>
  );
}

export function ArticleFaq({ items }: { items: { question: string; answer: string }[] }) {
  return (
    <div className="divide-y divide-slate-200 rounded-2xl border border-slate-200 bg-white px-5 shadow-sm">
      {items.map((f, i) => (
        <details key={f.question} open={i === 0} className="group">
          <summary className="flex cursor-pointer list-none items-start gap-3 py-4 [&::-webkit-details-marker]:hidden">
            <h3 className="flex-1 text-base leading-6 font-bold text-navy">{typo(f.question)}</h3>
            <ChevronDown className="mt-0.5 size-5 shrink-0 text-teal-700 transition group-open:rotate-180" aria-hidden />
          </summary>
          <p className="pb-5 text-[15px] leading-7 text-slate-700">{typo(f.answer)}</p>
        </details>
      ))}
    </div>
  );
}

export type ArticleCardData = { href: string; title: string; image: string; tag?: string; text?: string; cover?: boolean };

/** Carte d'article avec photo, pour les listes et « À lire ensuite » ; « compact » : une ligne par article sur téléphone. */
export function ArticleCard({ a, level = "h3", compact = false }: { a: ArticleCardData; level?: "h2" | "h3"; compact?: boolean }) {
  const Title = level;
  return (
    <Link href={a.href} className={`group reveal glow-card flex h-full overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm ${compact ? "flex-row sm:flex-col" : "flex-col"}`}>
      <span className={`relative block shrink-0 overflow-hidden bg-sky ${a.cover ? "aspect-[1200/630]" : compact ? "w-28 sm:aspect-[16/9] sm:w-auto" : "aspect-[16/9]"}`}>
        <Image src={a.image} alt="" fill unoptimized sizes="(min-width: 1024px) 30vw, 100vw" className="object-cover transition duration-500 group-hover:scale-105" />
      </span>
      <span className={`flex min-w-0 flex-1 flex-col ${compact ? "p-4 sm:p-5" : "p-5"}`}>
        {a.tag && <span className="text-xs font-semibold text-teal-700">{a.tag}</span>}
        <Title className={`mt-1 leading-snug font-bold text-navy group-hover:text-teal-700 ${compact ? "text-base sm:text-lg" : "text-lg"}`}>{typo(a.title)}</Title>
        {a.text && <span className={`mt-2 text-sm leading-6 text-slate-600 ${compact ? "hidden sm:line-clamp-3" : "line-clamp-3"}`}>{typo(a.text)}</span>}
        <span className={`mt-auto inline-flex items-center gap-1 text-sm ${compact ? "pt-2 sm:pt-4" : "pt-4"} font-semibold text-teal-700`}>
          Lire <ArrowRight className="size-4 transition group-hover:translate-x-1" aria-hidden />
        </span>
      </span>
    </Link>
  );
}
