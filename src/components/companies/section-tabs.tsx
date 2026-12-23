"use client";

import { useEffect, useState } from "react";

/** Raccourcis vers les parties de la fiche ; la partie affichée à l'écran est soulignée. */
export function SectionTabs({ items }: { items: { id: string; label: string }[] }) {
  const [active, setActive] = useState(items[0]?.id);
  useEffect(() => {
    const seen = new Map<string, boolean>();
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) seen.set(e.target.id, e.isIntersecting);
        const first = items.find((i) => seen.get(i.id));
        if (first) setActive(first.id);
      },
      { rootMargin: "-140px 0px -45% 0px" },
    );
    for (const i of items) {
      const el = document.getElementById(i.id);
      if (el) io.observe(el);
    }
    return () => io.disconnect();
  }, [items]);
  return (
    <nav aria-label="Parties de la fiche" className="sticky top-16 z-20 mt-6 overflow-x-auto border-b border-slate-200 bg-slate-50/95 backdrop-blur [scrollbar-width:none]">
      <ul className="flex gap-6 sm:gap-8">
        {items.map((i) => (
          <li key={i.id} className="shrink-0">
            <a
              href={`#${i.id}`}
              aria-current={active === i.id ? "true" : undefined}
              className={`block border-b-3 py-3.5 text-sm font-semibold whitespace-nowrap transition ${active === i.id ? "border-teal text-navy" : "border-transparent text-slate-600 hover:text-navy"}`}
            >
              {i.label}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}
