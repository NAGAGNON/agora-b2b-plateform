"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Check, Handshake, Heart, MessageSquareText } from "lucide-react";
import { askIntroduction } from "@/app/actions/messages";
import { toggleFavorite } from "@/app/actions/engagement";
import { useToast } from "@/components/ui/toast";

type Props = {
  companyId: string;
  companyName: string;
  slug: string;
  signedIn: boolean;
  hasCompany: boolean;
  /** Conversation déjà ouverte avec cette entreprise : on la reprend au lieu d'envoyer une nouvelle demande. */
  conversationId: string | null;
};

const PRIMARY = "inline-flex h-12 items-center justify-center gap-2 rounded-xl px-5 text-sm font-bold transition duration-300 active:scale-95 disabled:opacity-60";

/** « Être mis en relation » : sans compte, inscription puis retour sur la fiche ; avec un compte, demande envoyée en un clic. */
export function IntroductionButton({ onDark = false, ...p }: Props & { onDark?: boolean }) {
  const [pending, start] = useTransition();
  const toast = useToast();
  const router = useRouter();
  const style = `${PRIMARY} ${onDark ? "bg-teal text-navy shadow-lg hover:brightness-105" : "w-full bg-teal-700 text-white shadow-md hover:bg-teal-800"}`;
  const label = (
    <>
      <Handshake className="size-4" aria-hidden /> Être mis en relation
    </>
  );
  if (!p.signedIn)
    return (
      <Link href={`/inscription?suite=${encodeURIComponent(`/entreprises/${p.slug}`)}`} className={style} data-testid={onDark ? "introduction-top" : "introduction"}>
        {label}
      </Link>
    );
  if (!p.hasCompany)
    return (
      <Link href={`/onboarding/entreprise?suite=${encodeURIComponent(`/entreprises/${p.slug}`)}`} className={style} data-testid={onDark ? "introduction-top" : "introduction"}>
        {label}
      </Link>
    );
  return (
    <button
      type="button"
      disabled={pending}
      className={style}
      data-testid={onDark ? "introduction-top" : "introduction"}
      onClick={() =>
        start(async () => {
          const r = await askIntroduction(p.companyId);
          if (r.ok) {
            toast(r.message ?? "Votre demande est envoyée.");
            router.refresh();
          } else toast(r.error, "error");
        })
      }
    >
      {pending ? "Envoi…" : label}
    </button>
  );
}

/** Encadré de la fiche : mise en relation en un clic, ou « peut-être plus tard » (gardée en favori, sans prévenir personne). */
export function InterestCard({ favorite, ...p }: Props & { favorite: boolean }) {
  const [kept, setKept] = useState(favorite);
  const [pending, start] = useTransition();
  const toast = useToast();
  return (
    <section aria-labelledby="interesse" className="rounded-3xl bg-gradient-to-br from-white from-55% to-teal-50 p-6 shadow-sm ring-1 ring-slate-200" data-testid="interest-card">
      <h2 id="interesse" className="text-lg font-bold text-navy">
        {p.conversationId ? `Vous échangez avec ${p.companyName}` : `Intéressé par ${p.companyName} ?`}
      </h2>
      {p.conversationId ? (
        <>
          <p className="mt-1 text-sm leading-relaxed text-slate-600">Votre demande est arrivée dans sa messagerie. La suite se passe dans la vôtre.</p>
          <Link href={`/dashboard/messages/${p.conversationId}`} className={`${PRIMARY} mt-4 w-full bg-teal-700 text-white shadow-md hover:bg-teal-800`}>
            <MessageSquareText className="size-4" aria-hidden /> Voir la conversation
          </Link>
        </>
      ) : (
        <>
          <p className="mt-1 text-sm leading-relaxed text-slate-600">
            {p.signedIn ? "Un clic suffit, sans rédiger de message. L'entreprise vous recontacte." : "Un clic suffit une fois votre compte gratuit créé. L'entreprise vous recontacte."}
          </p>
          <div className="mt-4">
            <IntroductionButton {...p} />
          </div>
        </>
      )}
      {kept ? (
        <p className="mt-3 flex items-center justify-center gap-2 rounded-xl bg-white px-4 py-3 text-sm font-semibold text-teal-800 ring-1 ring-teal/30" data-testid="kept-for-later">
          <Check className="size-4" aria-hidden /> Gardée dans vos favoris
        </p>
      ) : p.signedIn ? (
        <button
          type="button"
          disabled={pending}
          data-testid="later"
          onClick={() =>
            start(async () => {
              const r = await toggleFavorite("company", p.companyId);
              if (r.ok) setKept(true);
              else toast(r.error, "error");
            })
          }
          className={`${PRIMARY} mt-3 w-full bg-white text-navy ring-1 ring-slate-300 hover:bg-slate-50`}
        >
          <Heart className="size-4" aria-hidden /> Peut-être plus tard
        </button>
      ) : null}
    </section>
  );
}
