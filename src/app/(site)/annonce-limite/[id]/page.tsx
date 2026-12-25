import { buyerLabel, offerTitle } from "@/lib/readable-offer";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ExternalLink, Lock } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { isUuid } from "@/lib/format";
import { TRIAL_DAYS } from "@/lib/billing/offer";

export const metadata = { title: "Limite du gratuit atteinte", robots: { index: false } };

/** 3e annonce officielle du mois en Gratuit (lancement payant) : on explique et on propose l'essai. Le lien n'est jamais flouté. */
export default async function AnnonceLimite({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const { data: o } = await (await createClient()).from("opportunities").select("id, title, external_buyer_name").eq("id", id).maybeSingle();
  if (!o) notFound();
  return (
    <div className="mx-auto max-w-xl px-4 py-14" data-testid="official-limit">
      <div className="rounded-3xl bg-white p-8 shadow-sm ring-1 ring-slate-200">
        <span className="flex size-11 items-center justify-center rounded-2xl bg-teal-50 text-teal-700">
          <Lock className="size-5" aria-hidden />
        </span>
        <h1 className="mt-4 font-heading text-2xl font-bold text-navy">Limite du gratuit atteinte</h1>
        <p className="mt-2 text-slate-700">
          Vous avez déjà ouvert 2 annonces officielles ce mois-ci avec l&apos;offre Gratuite. Avec Pro, ouvrez toutes les annonces, préparez jusqu&apos;à
          20 candidatures guidées et recevez les nouvelles offres de votre métier chaque matin.
        </p>
        <p className="mt-4 rounded-2xl bg-slate-50 p-4 text-sm text-slate-600">
          <span className="font-semibold text-navy">{offerTitle(o.title)}</span>
          {o.external_buyer_name ? <span className="block">{buyerLabel(o.external_buyer_name)}</span> : null}
        </p>
        <div className="mt-6 flex flex-col gap-2">
          <Link href="/essai" className="inline-flex items-center justify-center rounded-xl bg-teal-600 px-5 py-3 font-semibold text-white hover:bg-teal-700">
            Essayer Pro gratuitement {TRIAL_DAYS} jours
          </Link>
          <Link href={`/opportunites/${o.id}`} className="inline-flex items-center justify-center gap-1.5 rounded-xl px-5 py-3 text-sm font-semibold text-slate-600 ring-1 ring-slate-300 hover:bg-slate-50">
            Plus tard, revenir à la fiche <ExternalLink className="size-4 rotate-180" aria-hidden />
          </Link>
        </div>
        <p className="mt-3 text-center text-xs text-slate-500">Carte demandée, aucun prélèvement pendant {TRIAL_DAYS} jours, arrêt en un clic. Le compteur repart à zéro le 1er du mois.</p>
      </div>
    </div>
  );
}
