"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { ArrowLeft, ArrowRight, Handshake, MessageSquareText, X } from "lucide-react";

const KEY = "lp-partner-welcome-v1";

const STEPS = [
  {
    title: "Votre nouvel onglet : « Contacts apportés par LinkPro B2B »",
    text: "Sur votre tableau de bord, une nouvelle rubrique liste chaque entreprise qui vous contacte grâce à LinkPro B2B : son nom, sa ville, le service choisi, l'appel d'offres concerné et la date. Vous savez ainsi d'où vient chaque contact.",
    img: null,
  },
  {
    title: "Comment les entreprises vous voient",
    text: "Quand un membre ouvre sa fiche de candidature, un petit encart discret vous présente, avec votre photo et votre prix d'appel (à partir de 50 €). Il apparaît au plus une fois par jour et disparaît si la personne le ferme.",
    img: { src: "/partners/apercu-encart.webp", w: 650, h: 440, alt: "Encart de présentation affiché sur la fiche de candidature" },
  },
  {
    title: "Votre fiche complète",
    text: "En cliquant sur « Voir son offre », l'entreprise découvre votre expérience et tous vos services, du moins cher au plus complet. Chaque service a son bouton pour vous écrire.",
    img: { src: "/partners/apercu-offre.webp", w: 800, h: 1007, alt: "Fiche complète avec les services et les prix" },
  },
  {
    title: "Où vous recevez les messages",
    text: "Les demandes arrivent dans votre Messagerie (icône bulle en haut de l'écran, ou « Messages » dans le menu), avec un message déjà préparé : le service souhaité, la date limite et le dossier concerné. Vous êtes aussi prévenue par une notification sur le site et par e-mail. Il suffit de répondre directement dans la conversation.",
    img: null,
  },
];

/** Présentation affichée une fois au partenaire, à sa prochaine connexion. */
export function PartnerWelcome({ firstName }: { firstName: string }) {
  const [open, setOpen] = useState(false);
  const [i, setI] = useState(0);

  useEffect(() => {
    let seen = false;
    try { seen = localStorage.getItem(KEY) === "1"; } catch {}
    if (!seen) {
      const t = setTimeout(() => setOpen(true), 600);
      return () => clearTimeout(t);
    }
  }, []);

  function close() {
    try { localStorage.setItem(KEY, "1"); } catch {}
    setOpen(false);
  }

  if (!open) {
    return (
      <button type="button" onClick={() => { setI(0); setOpen(true); }} className="text-xs font-semibold text-teal-700 underline underline-offset-2">
        Revoir la présentation de mon espace partenaire
      </button>
    );
  }

  const s = STEPS[i];
  const last = i === STEPS.length - 1;
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-navy/50 p-0 backdrop-blur-sm sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-label="Présentation de votre espace partenaire" data-testid="partner-welcome">
      <div className="max-h-[92vh] w-full max-w-xl overflow-y-auto rounded-t-3xl bg-white shadow-2xl sm:rounded-3xl">
        <div className="relative bg-gradient-to-br from-navy via-navy to-violet-500 px-6 pb-5 pt-6 text-white">
          <button type="button" onClick={close} className="absolute right-4 top-4 rounded-full p-1 text-white/80 hover:bg-white/10" aria-label="Fermer"><X className="size-5" /></button>
          <p className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-2.5 py-1 text-[11px] font-bold uppercase tracking-wide ring-1 ring-white/20"><Handshake className="size-3.5" aria-hidden /> Espace partenaire</p>
          <h2 className="mt-3 font-heading text-xl font-bold text-white">Bienvenue {firstName} !</h2>
          <p className="mt-1 text-sm text-white/80">Voici ce qui a changé pour vous sur LinkPro B2B.</p>
        </div>
        <div className="space-y-4 px-6 py-5">
          <p className="text-xs font-semibold text-slate-500">Étape {i + 1} sur {STEPS.length}</p>
          <h3 className="font-heading text-lg font-bold text-navy">{s.title}</h3>
          <p className="text-sm leading-relaxed text-slate-600">{s.text}</p>
          {s.img && (
            <div className="overflow-hidden rounded-2xl bg-slate-50 p-3 ring-1 ring-slate-200">
              <Image src={s.img.src} width={s.img.w} height={s.img.h} alt={s.img.alt} className="mx-auto h-auto max-h-[45vh] w-auto rounded-xl" />
            </div>
          )}
          {last && (
            <Link href="/dashboard/messages" onClick={close} className="inline-flex items-center gap-1.5 text-sm font-semibold text-teal-700 underline underline-offset-2">
              <MessageSquareText className="size-4" aria-hidden /> Ouvrir ma messagerie
            </Link>
          )}
          <div className="flex items-center justify-between gap-2 pt-2">
            <button type="button" onClick={() => setI(i - 1)} disabled={i === 0} className="inline-flex items-center gap-1 rounded-xl px-3 py-2 text-sm font-semibold text-slate-600 disabled:opacity-30">
              <ArrowLeft className="size-4" aria-hidden /> Précédent
            </button>
            <div className="flex gap-1.5" aria-hidden>
              {STEPS.map((_, k) => <span key={k} className={`h-1.5 rounded-full ${k === i ? "w-5 bg-navy" : "w-1.5 bg-slate-300"}`} />)}
            </div>
            {last ? (
              <button type="button" onClick={close} className="rounded-xl bg-navy px-4 py-2 text-sm font-bold text-white">J&apos;ai compris</button>
            ) : (
              <button type="button" onClick={() => setI(i + 1)} className="inline-flex items-center gap-1 rounded-xl bg-navy px-4 py-2 text-sm font-bold text-white">
                Suivant <ArrowRight className="size-4" aria-hidden />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
