import Link from "next/link";
import { freeLaunch } from "@/lib/billing/entitlements";
import { founderWave, onFounderList } from "@/lib/billing/founder-list";
import { FOUNDER_PRICE_HT, REGULAR_PRICE_HT } from "@/lib/billing/founder";
import { formatEuros } from "@/lib/billing/plans";
import { FounderJoinButton } from "@/components/billing/founder-join-button";

const endFmt = new Intl.DateTimeFormat("fr-FR", { timeZone: "Europe/Paris", weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });

/**
 * Bandeau de lancement : le site est gratuit jusqu'au vrai lancement ; les membres de la liste paieront
 * l'offre Pro au tarif fondateur. Par vagues d'une semaine numérotées, avec leur vraie date de fin.
 * Visiteur non connecté : bouton d'inscription.
 */
export async function LaunchFounderNote({ userId, now }: { userId: string | null; now: number }) {
  if (!(await freeLaunch())) return null;
  const wave = founderWave(now);
  const joined = userId ? await onFounderList(userId) : false;
  const price = formatEuros(FOUNDER_PRICE_HT);
  const regular = formatEuros(REGULAR_PRICE_HT);
  return (
    <section className="rounded-[1.5rem] bg-white p-6 ring-1 ring-slate-200" data-testid="launch-founder-note" aria-label="Offre de lancement">
      <p className="text-sm font-semibold text-teal-700">Offre de lancement · Vague {wave.number}</p>
      <h2 className="mt-1 text-xl font-extrabold text-navy">Gratuit aujourd&apos;hui. Moins cher demain.</h2>
      <p className="mt-3 flex items-baseline gap-2">
        <span className="shrink-0 font-heading text-4xl font-extrabold tracking-[-0.03em] whitespace-nowrap text-navy">{price}</span>
        <span className="text-sm text-slate-600">
          HT / mois au lieu de <span className="line-through">{regular} HT</span>
        </span>
      </p>
      <p className="mt-2 text-[15px] text-slate-700">
        LinkProB2B est gratuit jusqu&apos;au vrai lancement. Inscrivez-vous sur la liste pour garder ce prix pendant les 3 premiers mois de l&apos;offre Pro.
      </p>
      <div className="mt-4">
        {userId ? (
          <FounderJoinButton joined={joined} price={price} regular={regular} className="w-full" />
        ) : (
          <Link href="/inscription?suite=/dashboard" className="inline-flex w-full items-center justify-center rounded-xl bg-teal px-5 py-3 text-sm font-bold text-navy hover:bg-teal-400">
            Créer mon compte gratuit
          </Link>
        )}
      </div>
      <p className="mt-3 text-sm text-slate-600">
        Rien à payer aujourd&apos;hui, la liste ne vous engage à rien.{!joined && <> Fin de la vague : {endFmt.format(new Date(wave.endsAt))}.</>}
      </p>
    </section>
  );
}
