import Link from "next/link";
import { ArrowRight, Gift } from "lucide-react";

/** Rappel discret du cadeau de Noël, tant que l'entreprise ne l'a pas ouvert. */
export function GiftCard({ company }: { company: string }) {
  return (
    <section className="rounded-[1.5rem] bg-teal-50 p-6" data-testid="gift-card">
      <span className="flex size-11 items-center justify-center rounded-xl bg-white text-teal-700">
        <Gift className="size-6" aria-hidden />
      </span>
      <div className="mt-4">
        <h2 className="text-lg font-bold text-navy">Votre cadeau de Noël vous attend</h2>
        <p className="mt-1 text-[15px] text-slate-700">Pour faire connaître {company}. À ouvrir jusqu&apos;au 14 janvier.</p>
      </div>
      <Link href="/cadeau" className="mt-4 inline-flex min-h-11 items-center gap-2 rounded-xl bg-teal-700 px-5 font-semibold text-white transition-colors hover:bg-teal-800">
        Ouvrir mon cadeau <ArrowRight className="size-5" aria-hidden />
      </Link>
    </section>
  );
}
