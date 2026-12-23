import Link from "next/link";
import { ArrowRight, Gift } from "lucide-react";

/** Rappel discret du cadeau de Noël, tant que l'entreprise ne l'a pas ouvert. */
export function GiftCard({ company }: { company: string }) {
  return (
    <section className="gift-scene flex animate-rise flex-col items-start gap-4 rounded-3xl p-5 text-white shadow-lg sm:flex-row sm:items-center sm:p-6" data-testid="gift-card">
      <span className="flex size-14 shrink-0 items-center justify-center rounded-2xl bg-white text-teal-700 shadow">
        <Gift className="size-7" aria-hidden />
      </span>
      <div className="min-w-0 flex-1">
        <h2 className="text-xl font-extrabold text-white">Votre cadeau de Noël vous attend</h2>
        <p className="mt-0.5 text-white/90">Un mois de campagne offert pour {company}. À ouvrir jusqu&apos;au 15 janvier.</p>
      </div>
      <Link href="/cadeau" className="inline-flex min-h-12 items-center gap-2 rounded-xl bg-white px-5 font-bold text-teal-800 transition hover:-translate-y-0.5 hover:bg-teal-50">
        Ouvrir mon cadeau <ArrowRight className="size-5" aria-hidden />
      </Link>
    </section>
  );
}
