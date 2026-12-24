"use client";

import { useEffect, useState } from "react";
import { ChevronDown, List } from "lucide-react";
import { cn } from "@/lib/cn";

export type TocItem = { id: string; label: string };

/** Sommaire d'un article : la partie en cours de lecture est mise en avant. */
export function ArticleToc({ items }: { items: TocItem[] }) {
  const [active, setActive] = useState(items[0]?.id);
  useEffect(() => {
    const sections = items.map((i) => document.getElementById(i.id)).filter((x): x is HTMLElement => Boolean(x));
    const io = new IntersectionObserver(
      (entries) => {
        const visible = entries.filter((e) => e.isIntersecting);
        if (visible.length) setActive(visible[visible.length - 1].target.id);
      },
      { rootMargin: "-20% 0px -65% 0px" },
    );
    sections.forEach((s) => io.observe(s));
    return () => io.disconnect();
  }, [items]);
  return (
    <nav aria-label="Dans cet article">
      <p className="text-xs font-bold tracking-wide text-slate-500 uppercase">Dans cet article</p>
      <ol className="mt-3 border-l-2 border-slate-200">
        {items.map((i) => (
          <li key={i.id}>
            <a
              href={`#${i.id}`}
              aria-current={active === i.id ? "location" : undefined}
              className={cn(
                "-ml-0.5 block border-l-2 py-1.5 pl-4 text-sm leading-5 transition",
                active === i.id ? "border-teal-600 font-semibold text-navy" : "border-transparent text-slate-600 hover:text-navy",
              )}
            >
              {i.label}
            </a>
          </li>
        ))}
      </ol>
    </nav>
  );
}

/** Version téléphone : repliée, elle ne pousse pas le contenu vers le bas. */
export function ArticleTocMobile({ items }: { items: TocItem[] }) {
  return (
    <details className="group rounded-2xl border border-slate-200 bg-white lg:hidden">
      <summary className="flex cursor-pointer list-none items-center gap-2 px-4 py-3.5 font-semibold text-navy [&::-webkit-details-marker]:hidden">
        <List className="size-5 text-teal-700" aria-hidden /> Dans cet article
        <ChevronDown className="ml-auto size-5 text-slate-500 transition group-open:rotate-180" aria-hidden />
      </summary>
      <ol className="border-t border-slate-100 px-4 py-2">
        {items.map((i) => (
          <li key={i.id}>
            <a href={`#${i.id}`} className="block py-2 text-[15px] text-slate-700">
              {i.label}
            </a>
          </li>
        ))}
      </ol>
    </details>
  );
}
