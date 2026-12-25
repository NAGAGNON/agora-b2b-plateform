import Link from "next/link";
import { ArrowUpRight } from "lucide-react";

export type QuickTile = { href: string; title: string; text: string; image: string };

/** Raccourcis illustrés vers les grandes actions de l'espace membre. */
export function QuickTiles({ tiles }: { tiles: QuickTile[] }) {
  return (
    <nav aria-label="Accès rapides">
      <ul className="grid gap-px overflow-hidden rounded-[1.5rem] bg-slate-200 ring-1 ring-slate-200 sm:grid-cols-2">
        {tiles.map((t) => (
          <li key={t.href} className="bg-white">
            <Link href={t.href} className="group flex h-full items-start justify-between gap-3 p-5 transition-colors hover:bg-teal-50/60">
              <span>
                <span className="block font-heading text-lg font-bold text-navy group-hover:text-teal-700">{t.title}</span>
                <span className="mt-1 block text-sm text-slate-600">{t.text}</span>
              </span>
              <ArrowUpRight className="mt-1 size-5 shrink-0 text-teal-700" aria-hidden />
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
