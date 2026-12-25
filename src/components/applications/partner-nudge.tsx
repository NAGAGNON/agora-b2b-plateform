"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { ArrowRight, BadgeCheck, Check, ExternalLink, GraduationCap, Handshake, Send, Sparkles, X } from "lucide-react";
import { contactPartner, trackPartner } from "@/app/actions/partners";
import { partnerMessage, type Partner } from "@/lib/partners";
import type { ActionResult } from "@/lib/validation";
import { Notice } from "@/components/ui/notice";
import { SubmitButton } from "@/components/ui/submit-button";

/**
 * Encart d'un partenaire d'accompagnement sur la fiche de candidature.
 * Apparaît discrètement en bas de l'écran ; après une fermeture, ne revient plus tout seul (30 j, ou 7 j pour « Plus tard »).
 * Chaque étape est suivie (affichage, ouverture, service choisi, message envoyé).
 */
const PAUSE_KEY = (k: string) => `lp-partner-${k}-pause-until`;
/** Après une fermeture, l'encart ne revient plus tout seul : 30 jours (Fermer) ou 7 jours (Plus tard). */
const isPaused = (k: string) => {
  try {
    return Number(localStorage.getItem(PAUSE_KEY(k)) ?? 0) > Date.now();
  } catch {
    return false;
  }
};
const pause = (k: string, days: number) => {
  try {
    localStorage.setItem(PAUSE_KEY(k), String(Date.now() + days * 86_400_000));
  } catch {}
};

export function PartnerNudge({ partner, logo, opportunityId, offerTitle, stage, paused, forceOpen = false }: { partner: Partner; logo: string | null; opportunityId: string; offerTitle: string | null; stage: string; paused: boolean; forceOpen?: boolean }) {
  const [toast, setToast] = useState(false);
  const [open, setOpen] = useState(false);
  const [chosen, setChosen] = useState<string | null>(null);
  const [mounted, setMounted] = useState(false);
  const shown = useRef(false);
  const [state, action] = useActionState((prev: ActionResult | null, fd: FormData) => contactPartner(prev, fd), null);

  useEffect(() => {
    const id = setTimeout(() => setMounted(true), 0);
    return () => clearTimeout(id);
  }, []);
  useEffect(() => {
    if (!mounted || paused || shown.current) return;
    if (forceOpen) {
      shown.current = true;
      const id = setTimeout(() => setOpen(true), 0);
      return () => clearTimeout(id);
    }
    if (isPaused(partner.key)) return;
    const id = setTimeout(() => {
      shown.current = true;
      setToast(true);
      // Montrée une seule fois : ensuite il ne reste que le petit bouton à gauche
      pause(partner.key, 3650);
      void trackPartner(partner.key, "shown", opportunityId, stage);
    }, 2000);
    return () => clearTimeout(id);
  }, [mounted, paused, partner.key, opportunityId, stage, forceOpen]);

  const close = (kind: "dismissed" | "later") => {
    pause(partner.key, 3650);
    setToast(false);
    void trackPartner(partner.key, kind, opportunityId, stage);
  };
  const openSheet = () => {
    setToast(false);
    setOpen(true);
    void trackPartner(partner.key, "opened", opportunityId, stage);
  };
  const choose = (key: string) => {
    setChosen(key);
    void trackPartner(partner.key, "service_click", opportunityId, stage, key);
  };
  const service = partner.services.find((s) => s.key === chosen);
  const first = partner.person.split(" ")[0];

  if (!mounted) return null;
  return createPortal(
    <>
      {toast && !open && (
        <div className="floating fixed inset-x-3 bottom-24 z-[90] animate-rise sm:inset-x-auto sm:left-6 sm:bottom-6 sm:w-[380px]" role="complementary" aria-label="Accompagnement" data-testid="partner-toast">
          <div className="relative overflow-hidden rounded-2xl bg-white p-4 shadow-2xl ring-1 ring-slate-200">
            <div className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-teal to-violet" aria-hidden />
            <button type="button" onClick={() => close("dismissed")} className="absolute top-2.5 right-2.5 rounded-full p-1.5 text-slate-400 hover:bg-slate-100 hover:text-navy" aria-label="Fermer" data-testid="partner-close">
              <X className="size-4" aria-hidden />
            </button>
            <div className="flex gap-3 pr-6">
              <PartnerFace partner={partner} logo={logo} />
              <div className="min-w-0">
                <p className="text-xs font-bold tracking-wide text-teal-700 uppercase">Partenaire LinkPro B2B</p>
                <p className="mt-0.5 font-heading font-bold text-navy">Besoin d&apos;un coup de main pour ce dossier ?</p>
                <p className="mt-1 text-sm text-slate-600">
                  {partner.person}, {partner.pitch[0].toLowerCase()}, peut monter votre dossier ou rédiger votre mémoire avec vous.
                </p>
                <p className="mt-1.5 inline-flex rounded-full bg-teal-50 px-2.5 py-0.5 text-xs font-bold text-teal-700">À partir de {partner.fromPrice}</p>
              </div>
            </div>
            <div className="mt-3 flex gap-2">
              <button type="button" onClick={openSheet} className="btn-shine inline-flex h-10 flex-1 items-center justify-center gap-1.5 rounded-xl bg-navy px-4 text-sm font-bold text-white" data-testid="partner-open">
                Voir son offre <ArrowRight className="size-4" aria-hidden />
              </button>
              <button type="button" onClick={() => close("later")} className="h-10 rounded-xl px-3 text-sm font-semibold text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50">
                Plus tard
              </button>
            </div>
          </div>
        </div>
      )}

      {!toast && !open && (
        <button type="button" onClick={openSheet} className="floating fixed left-3 bottom-24 z-[80] inline-flex items-center gap-1.5 rounded-full bg-white px-3.5 py-2 text-xs font-bold text-navy shadow-lg ring-1 ring-slate-200 hover:ring-teal sm:left-6 sm:bottom-6" data-testid="partner-pill">
          <Handshake className="size-4 text-teal-700" aria-hidden /> Besoin d&apos;accompagnement ?
        </button>
      )}

      {open && (
        <div className="fixed inset-0 z-[120] flex items-end justify-center bg-navy/50 p-0 backdrop-blur-sm sm:items-center sm:p-6" role="dialog" aria-modal="true" aria-labelledby="partner-title" data-testid="partner-sheet">
          <div className="max-h-[94dvh] w-full max-w-2xl animate-rise overflow-y-auto rounded-t-3xl bg-white shadow-2xl sm:rounded-3xl">
            <div className="relative bg-gradient-to-br from-navy via-navy to-violet/80 px-5 pt-6 pb-5 text-white sm:px-7">
              <button type="button" onClick={() => setOpen(false)} className="absolute top-3 right-3 rounded-full p-2 text-white/70 hover:bg-white/10 hover:text-white" aria-label="Fermer" data-testid="partner-sheet-close">
                <X className="size-5" aria-hidden />
              </button>
              <div className="flex items-center gap-4">
                <PartnerFace partner={partner} logo={logo} big />
                <div className="min-w-0">
                  <p className="inline-flex items-center gap-1 rounded-full bg-white/15 px-2.5 py-0.5 text-[11px] font-bold tracking-wide uppercase">
                    <BadgeCheck className="size-3.5" aria-hidden /> Partenaire recommandé
                  </p>
                  <h2 id="partner-title" className="mt-1.5 font-heading text-xl font-bold text-white sm:text-2xl">{partner.person}</h2>
                  <p className="text-sm text-white/80">{partner.role} · {partner.brand}</p>
                </div>
              </div>
              <p className="mt-4 font-heading text-lg font-bold text-white sm:text-xl">Vous voulez vous développer avec les marchés publics ? {first} vous aide à les remporter.</p>
              <ul className="mt-3 grid gap-1.5 text-sm sm:grid-cols-1">
                {partner.pitch.map((p) => (
                  <li key={p} className="flex items-start gap-2"><Check className="mt-0.5 size-4 shrink-0 text-teal" aria-hidden /> {p}</li>
                ))}
              </ul>
            </div>

            <div className="px-5 py-5 sm:px-7">
              {!service ? (
                <>
                  <p className="font-heading font-bold text-navy">De quoi avez-vous besoin ?</p>
                  <p className="text-sm text-slate-600">Choisissez un service : vous écrivez directement à {first} dans votre messagerie.</p>
                  <ul className="mt-3 grid gap-2.5 sm:grid-cols-2" data-testid="partner-services">
                    {partner.services.map((s) => (
                      <li key={s.key}>
                        <button type="button" onClick={() => choose(s.key)} className="group flex h-full w-full flex-col rounded-2xl bg-slate-50 p-3.5 text-left ring-1 ring-slate-200 transition hover:-translate-y-px hover:bg-white hover:shadow-md hover:ring-teal" data-testid={`partner-service-${s.key}`}>
                          <span className="font-semibold text-navy">{s.title}</span>
                          {s.detail && <span className="mt-0.5 text-xs text-slate-500">{s.detail}</span>}
                          <span className="mt-auto flex items-center justify-between pt-2.5">
                            <span className="text-sm font-bold text-teal-700">{s.price}</span>
                            <span className="inline-flex items-center gap-1 rounded-lg bg-navy px-2.5 py-1 text-xs font-bold text-white group-hover:bg-teal-700">
                              {s.price === "Sur devis" ? "Demander un devis" : "Choisir"} <ArrowRight className="size-3" aria-hidden />
                            </span>
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                  <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500">
                    <span className="inline-flex items-center gap-1"><Sparkles className="size-3.5" aria-hidden /> Gain de temps, réponses plus efficaces, meilleure compréhension des attentes des acheteurs</span>
                    <span className="inline-flex items-center gap-1"><GraduationCap className="size-3.5" aria-hidden /> Formation : prise en charge OPCO possible</span>
                    <Link href={`/entreprises/${partner.slug}`} className="inline-flex items-center gap-1 font-semibold text-teal-700 hover:underline">Voir sa fiche <ExternalLink className="size-3" aria-hidden /></Link>
                  </div>
                </>
              ) : (
                <form action={action} className="space-y-3" data-testid="partner-form">
                  <input type="hidden" name="partner" value={partner.key} />
                  <input type="hidden" name="service" value={service.key} />
                  <input type="hidden" name="opportunityId" value={opportunityId} />
                  <input type="hidden" name="stage" value={stage} />
                  <div className="flex items-center justify-between gap-3 rounded-2xl bg-teal-50 p-3 ring-1 ring-teal/30">
                    <div>
                      <p className="font-semibold text-navy">{service.title}</p>
                      <p className="text-sm font-bold text-teal-700">{service.price}</p>
                    </div>
                    <button type="button" onClick={() => setChosen(null)} className="text-xs font-semibold text-slate-600 underline">Changer</button>
                  </div>
                  <label htmlFor="partner-body" className="block text-sm font-semibold text-navy">Votre message à {first} (complétez les lignes)</label>
                  <textarea id="partner-body" name="body" rows={9} defaultValue={partnerMessage(partner, service, offerTitle)} className="w-full rounded-xl border border-slate-300 p-3 text-sm focus:border-teal focus:ring-2 focus:ring-teal/30 focus:outline-none" />
                  {state && !state.ok && <Notice tone="error">{state.error}</Notice>}
                  <SubmitButton className="w-full" pendingLabel="Envoi…">
                    <Send className="size-4" aria-hidden /> Envoyer à {first}
                  </SubmitButton>
                  <p className="text-center text-xs text-slate-500">Votre message arrive dans sa messagerie LinkPro B2B ; la suite se passe dans « Messages ».</p>
                </form>
              )}
            </div>
          </div>
        </div>
      )}
    </>,
    document.body,
  );
}

function PartnerFace({ partner, logo, big = false }: { partner: Partner; logo: string | null; big?: boolean }) {
  const size = big ? "size-20" : "size-14";
  return (
    <span className={`relative block shrink-0 self-start ${size}`}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={partner.photo} alt={partner.person} className={`${size} rounded-full object-cover ring-2 ring-white shadow-md`} />
      {logo && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={logo} alt={partner.brand} className="absolute -right-1 -bottom-1 size-7 keep-light rounded-full bg-white object-contain p-0.5 shadow ring-1 ring-slate-200" />
      )}
    </span>
  );
}
