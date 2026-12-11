import Link from "next/link";
import { ArrowRight, Lock } from "lucide-react";

/** Encart « réservé aux membres » des pages publiques de résultats : on voit qu'il y a plus, sans le voir. */
export function MembersTeaser({ hidden, what, next }: { hidden: number; what: string; next: string }) {
  if (hidden <= 0) return null;
  return (
    <div className="relative mt-4" data-testid="members-teaser">
      <div aria-hidden className="space-y-2 select-none">
        {[0, 1, 2].map((i) => (
          <div key={i} className="h-16 rounded-2xl bg-white p-4 ring-1 ring-slate-200 blur-[3px]">
            <div className="h-3 w-2/3 rounded bg-slate-200" />
            <div className="mt-2 h-2.5 w-1/3 rounded bg-slate-100" />
          </div>
        ))}
      </div>
      <div className="absolute inset-0 flex items-center justify-center bg-gradient-to-b from-canvas/40 to-canvas/95 px-4">
        <div className="max-w-md animate-pop rounded-3xl bg-gradient-to-br from-navy via-navy-700 to-petrol p-5 text-center text-white shadow-2xl shadow-navy/30">
          <span className="mx-auto flex size-10 items-center justify-center rounded-2xl bg-white/10 ring-1 ring-white/20">
            <Lock className="size-5 text-teal-300" aria-hidden />
          </span>
          <p className="mt-3 font-extrabold">
            + {new Intl.NumberFormat("fr-FR").format(hidden)} {what} réservé{hidden > 1 ? "s" : ""} aux membres
          </p>
          <p className="mt-1 text-sm text-white/80">Créez votre compte gratuit pour tout voir : acheteurs, dates, avis officiels.</p>
          <div className="mt-4 flex flex-wrap justify-center gap-2">
            <Link href={`/inscription?suite=${encodeURIComponent(next)}`} className="group inline-flex items-center gap-2 rounded-2xl bg-teal px-4 py-2.5 text-sm font-bold text-navy shadow-lg shadow-teal/30 transition hover:-translate-y-0.5 hover:bg-teal-400">
              Créer mon compte gratuit <ArrowRight className="size-4 transition group-hover:translate-x-1" aria-hidden />
            </Link>
            <Link href={`/connexion?suite=${encodeURIComponent(next)}`} className="inline-flex items-center rounded-2xl px-4 py-2.5 text-sm font-semibold text-white ring-1 ring-white/30 transition hover:bg-white/10">
              Se connecter
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
