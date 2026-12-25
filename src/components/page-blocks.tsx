import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { Check, ChevronDown, X } from "lucide-react";
import { cn } from "@/lib/cn";

/** Blocs communs des pages de présentation : même style partout, textes complets (utiles aux lecteurs et à Google). */
const TONES = ["bg-teal-50 text-teal-700", "bg-sky-50 text-sky-700", "bg-violet-50 text-violet-700", "bg-rose-50 text-rose-700"] as const;

/** Espaces insécables : jamais de « ? » ou de « : » seul en début de ligne. */
const nb = <T,>(t: T) => (typeof t === "string" ? t.replace(/ ([?:;!»→])/g, "\u00a0$1").replace(/« /g, "«\u00a0") : t);

/** `split` : titre à gauche, contenu à droite sur grand écran (évite une moitié de page vide). */
export function Section({
  id,
  title,
  intro,
  tone = "plain",
  split = false,
  children,
}: {
  id: string;
  title: string;
  intro?: ReactNode;
  tone?: "plain" | "soft";
  split?: boolean;
  children: ReactNode;
}) {
  return (
    <section aria-labelledby={id} className={cn("scroll-mt-24 py-12 sm:py-16", tone === "soft" && "border-y border-slate-200 bg-canvas")}>
      <div className={cn("container-page", split && "lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1.9fr)] lg:gap-16")}>
        <div className={cn(split && "lg:sticky lg:top-28 lg:self-start")}>
          <h2 id={id} className="max-w-3xl text-2xl font-extrabold text-balance text-navy sm:text-3xl">
            {nb(title)}
          </h2>
          {intro && <div className="mt-3 max-w-3xl leading-relaxed text-slate-700">{nb(intro)}</div>}
        </div>
        <div className={cn("mt-8", split && "lg:mt-0")}>{children}</div>
      </div>
    </section>
  );
}

type Item = { icon: LucideIcon; title: string; text: ReactNode };

export function CardGrid({ items, cols = 3 }: { items: Item[]; cols?: 2 | 3 | 4 | 5 }) {
  return (
    <ul className={cn("grid gap-4 sm:grid-cols-2", cols === 3 && "lg:grid-cols-3", cols === 4 && "lg:grid-cols-4", cols === 5 && "lg:grid-cols-5")}>
      {items.map((b, i) => (
        <li key={b.title} className="reveal glow-card rounded-2xl border border-slate-200 bg-white p-6">
          <span className={cn("grid size-11 place-items-center rounded-xl", TONES[i % TONES.length])}>
            <b.icon className="size-5" aria-hidden />
          </span>
          <h3 className="mt-4 text-lg font-bold text-navy">{nb(b.title)}</h3>
          <div className="mt-1.5 text-[15px] leading-relaxed text-slate-600">{nb(b.text)}</div>
        </li>
      ))}
    </ul>
  );
}

/** Étapes dans l'ordre : le numéro porte l'information. */
export function Steps({ items }: { items: { title: string; text: ReactNode }[] }) {
  return (
    <ol className="relative max-w-3xl space-y-8 before:absolute before:top-3 before:bottom-3 before:left-5 before:w-0.5 before:bg-gradient-to-b before:from-teal before:to-sky-200">
      {items.map((s, i) => (
        <li key={s.title} className="reveal relative flex gap-5">
          <span aria-hidden className="grid size-10 shrink-0 place-items-center rounded-full bg-navy font-bold text-white ring-4 ring-white">
            {i + 1}
          </span>
          <div className="min-w-0 pt-1.5">
            <h3 className="text-lg font-bold text-navy">{nb(s.title)}</h3>
            <div className="mt-1 leading-relaxed text-slate-700">{nb(s.text)}</div>
          </div>
        </li>
      ))}
    </ol>
  );
}

export function CheckList({ items, no = false, cols = 1 }: { items: ReactNode[]; no?: boolean; cols?: 1 | 2 }) {
  const Icon = no ? X : Check;
  return (
    <ul className={cn("grid content-start gap-x-10 gap-y-3.5", cols === 2 && "md:grid-cols-2")}>
      {items.map((t, i) => (
        <li key={i} className="flex gap-3 leading-relaxed text-slate-700">
          <span aria-hidden className={cn("mt-1 grid size-5 shrink-0 place-items-center rounded-full", no ? "bg-slate-200 text-slate-600" : "bg-teal-600 text-white")}>
            <Icon className="size-3" strokeWidth={3} />
          </span>
          <span className="min-w-0">{nb(t)}</span>
        </li>
      ))}
    </ul>
  );
}

/** Questions repliées : le texte reste entier dans la page, donc lisible par Google. */
export function Questions({ items }: { items: { q: string; a: ReactNode }[] }) {
  return (
    <div className="divide-y divide-slate-200 overflow-hidden rounded-2xl border border-slate-200 bg-white">
      {items.map((f) => (
        <details key={f.q} className="group">
          <summary className="flex cursor-pointer list-none items-center gap-4 px-5 py-4 font-semibold text-navy transition hover:bg-teal-50/60 [&::-webkit-details-marker]:hidden">
            <span className="flex-1">{nb(f.q)}</span>
            <ChevronDown className="size-5 shrink-0 text-teal-700 transition group-open:rotate-180" aria-hidden />
          </summary>
          <p className="px-5 pb-5 leading-relaxed text-slate-700">{nb(f.a)}</p>
        </details>
      ))}
    </div>
  );
}

export function CtaBand({ title, text, children }: { title: string; text?: ReactNode; children: ReactNode }) {
  return (
    <section className="container-page py-12 sm:py-16">
      <div className="flex flex-col items-start gap-6 rounded-3xl bg-gradient-to-br from-navy-900 via-navy to-petrol p-8 text-white sm:p-12 lg:flex-row lg:items-center lg:justify-between">
        <div className="max-w-xl">
          <h2 className="text-2xl font-extrabold text-balance text-white sm:text-3xl">{nb(title)}</h2>
          {text && <div className="mt-2 text-slate-200 [&_a]:underline">{nb(text)}</div>}
        </div>
        <div className="flex flex-wrap gap-3">{children}</div>
      </div>
    </section>
  );
}
